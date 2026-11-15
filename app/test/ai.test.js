const { describe, it } = require('node:test');
const assert = require('node:assert');
const { createAi } = require('../src/ai');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function chatCompletion(content) {
  return jsonResponse({
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 1700000000,
    model: 'test-model',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
}

describe('ai client', () => {
  it('uses response_format json_schema by default and includes JSON shape instructions', async () => {
    const requests = [];
    const mockFetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      return chatCompletion(JSON.stringify({ order: [2, 1], reason: 'Urgent first.' }));
    };

    const ai = createAi(
      { url: 'https://api.openai.com/v1', key: 'sk-test', model: 'gpt-4o-mini' },
      mockFetch
    );
    const result = await ai.prioritize([
      { id: 1, title: 'Low', notes: '' },
      { id: 2, title: 'Urgent', notes: '' },
    ]);

    assert.deepStrictEqual(result, { order: [2, 1], reason: 'Urgent first.' });
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].response_format?.type, 'json_schema');
    assert.match(requests[0].messages[0].content, /json/i);
    assert.match(requests[0].messages[0].content, /"order"/);
  });

  it('disables schema and falls back to json_object when API rejects json_schema (e.g. DeepSeek), remembering the mode', async () => {
    const requests = [];
    const mockFetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.response_format?.type === 'json_schema') {
        return jsonResponse(
          { error: { message: 'This response_format type is unavailable now', type: 'invalid_request_error' } },
          400
        );
      }
      if (requests.length === 2) {
        return chatCompletion(JSON.stringify({ steps: ['Write tests', 'Run suite'] }));
      }
      return chatCompletion(
        JSON.stringify({ assignments: [{ todoId: 10, tagNames: ['work'] }] })
      );
    };

    const ai = createAi(
      { url: 'https://api.deepseek.com/v1', key: 'sk-test', model: 'deepseek-chat' },
      mockFetch
    );

    const breakdown = await ai.breakdown({ title: 'Ship feature', notes: '' });
    assert.deepStrictEqual(breakdown, { steps: ['Write tests', 'Run suite'] });
    assert.strictEqual(requests.length, 2);
    assert.strictEqual(requests[0].response_format?.type, 'json_schema');
    assert.deepStrictEqual(requests[1].response_format, { type: 'json_object' });

    const tagged = await ai.autoTag({
      todos: [{ id: 10, title: 'Quarterly report', notes: '' }],
      tags: [{ name: 'work' }],
    });
    assert.deepStrictEqual(tagged, {
      assignments: [{ todoId: 10, tagNames: ['work'] }],
    });
    assert.strictEqual(requests.length, 3);
    assert.deepStrictEqual(requests[2].response_format, { type: 'json_object' });
  });

  it('falls back to omitting response_format when json_object is also rejected and strips fenced/think wrappers', async () => {
    const requests = [];
    const mockFetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.response_format) {
        return jsonResponse(
          { error: { message: `Unsupported response_format: ${body.response_format.type}` } },
          400
        );
      }
      return chatCompletion(
        '<think>Reasoning here</think>\n```json\n{"title": "Fixed title", "notes": "Clean notes"}\n```'
      );
    };

    const ai = createAi(
      { url: 'https://legacy-server.example.com/v1', key: 'sk-test', model: 'legacy-model' },
      mockFetch
    );

    const fixed = await ai.fixGrammar({ title: 'fixed title', notes: 'clean notes' });
    assert.deepStrictEqual(fixed, { title: 'Fixed title', notes: 'Clean notes' });
    assert.strictEqual(requests.length, 3);
    assert.strictEqual(requests[0].response_format?.type, 'json_schema');
    assert.strictEqual(requests[1].response_format?.type, 'json_object');
    assert.strictEqual('response_format' in requests[2], false);
  });

  it('handles concurrent requests downgrading together without overshooting mode', async () => {
    const requests = [];
    const mockFetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.response_format?.type === 'json_schema') {
        return jsonResponse(
          { error: { message: 'This response_format type is unavailable now' } },
          400
        );
      }
      const input = JSON.parse(body.messages[1].content);
      return chatCompletion(JSON.stringify({ title: `${input.title}!`, notes: '' }));
    };

    const ai = createAi(
      { url: 'https://proxy.example.com/v1', key: 'sk-test', model: 'deepseek-chat' },
      mockFetch
    );

    const results = await Promise.all([
      ai.fixGrammar({ title: 'One', notes: '' }),
      ai.fixGrammar({ title: 'Two', notes: '' }),
      ai.fixGrammar({ title: 'Three', notes: '' }),
    ]);

    assert.deepStrictEqual(
      results.map((r) => r.title),
      ['One!', 'Two!', 'Three!']
    );
    assert.ok(requests.every((r) => r.response_format != null));
    const after = await ai.fixGrammar({ title: 'Four', notes: '' });
    assert.strictEqual(after.title, 'Four!');
    assert.deepStrictEqual(requests[requests.length - 1].response_format, { type: 'json_object' });
  });

  it('does not retry unrelated API errors such as 401 or invalid model', async () => {
    let calls = 0;
    const mockFetch = async () => {
      calls++;
      return jsonResponse({ error: { message: 'Authentication Fails' } }, 401);
    };

    const ai = createAi(
      { url: 'https://api.openai.com/v1', key: 'bad-key', model: 'gpt-4o-mini' },
      mockFetch
    );

    await assert.rejects(
      () => ai.fixGrammar({ title: 'Test', notes: '' }),
      /AI request failed: Authentication Fails/
    );
    assert.strictEqual(calls, 1);

    let badModelCalls = 0;
    const aiBadModel = createAi(
      { url: 'https://api.openai.com/v1', key: 'sk-test', model: 'nonexistent' },
      async () => {
        badModelCalls++;
        return jsonResponse({ error: { message: 'Invalid model nonexistent' } }, 400);
      }
    );

    await assert.rejects(
      () => aiBadModel.fixGrammar({ title: 'Test', notes: '' }),
      /AI request failed: Invalid model nonexistent/
    );
    assert.strictEqual(badModelCalls, 1);
  });
});
