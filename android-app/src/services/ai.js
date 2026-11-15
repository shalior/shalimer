// Client-side AI service for Android
// Talks to OpenAI-compatible endpoint directly via fetch.
// Never trusts model output: validates exact permutation for reordering and non-empty title for grammar.

const PRIORITIZER_INSTRUCTIONS = `You order a person's todo list by priority. You receive todos as a JSON array with id, title and optional notes.
Put urgent, time-sensitive, blocking and high-impact items first, quick wins next, and vague or someday items last.
Keep related items next to each other when that makes sense.
You MUST output valid JSON conforming to this format:
{
  "order": [number, ...],
  "reason": "One short sentence explaining the ordering."
}
Return every id you were given exactly once, and no other ids.`;

const GRAMMAR_FIXER_INSTRUCTIONS = `You fix spelling, grammar, capitalisation and punctuation in todo items. You receive a JSON object with a title and optional notes.
Keep the meaning, the language, the tone and the length. Do not add content, do not answer or complete the todo, and do not add a trailing full stop to a short title.
If nothing needs fixing, return the text unchanged. Return notes as an empty string when none were given.
You MUST output valid JSON conforming to this format:
{
  "title": "Cleaned title string",
  "notes": "Cleaned notes string"
}`;

const BREAKDOWN_INSTRUCTIONS = `You break a task down into small, concrete, actionable subtasks. You receive a JSON object with a title, optional notes, and optional existingSubtasks.
Return 1 to 8 concise, directly actionable steps in logical execution order. Do not repeat existingSubtasks, and do not add vague filler.
You MUST output valid JSON conforming to this format:
{
  "steps": ["First step", "Second step"]
}`;

const AUTO_TAG_INSTRUCTIONS = `You categorize todo items using ONLY an existing set of allowed tags. You receive JSON { todos: [{ id, title, notes }], tags: [string] }.
Assign 0 to 2 matching tag names from the provided tags array to each todo. Never invent new tag names.
You MUST output valid JSON conforming to this format:
{
  "assignments": [{ "todoId": 1, "tagNames": ["work"] }]
}`;

function cleanJsonText(text) {
  let cleaned = text.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }
  return cleaned.trim();
}

async function callChatCompletion(config, system, prompt, temperature = 0.2) {
  if (!config?.url || !config?.key) {
    throw new Error('AI is not configured. Please configure your API key in Settings.');
  }

  const endpoint = config.url.replace(/\/+$/, '') + '/chat/completions';
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.key}`,
  };

  const body = {
    model: config.model || 'gpt-4o-mini',
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: typeof prompt === 'string' ? prompt : JSON.stringify(prompt) },
    ],
    temperature,
    response_format: { type: 'json_object' },
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    let msg = `AI request failed (${res.status})`;
    try {
      const parsed = JSON.parse(errorText);
      if (parsed.error?.message) msg = parsed.error.message;
    } catch {}
    throw new Error(msg);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI returned an empty response.');
  }

  try {
    return JSON.parse(cleanJsonText(content));
  } catch (err) {
    throw new Error(`Failed to parse AI JSON response: ${err.message}`);
  }
}

export function createAi(config) {
  return {
    async prioritize(todos) {
      const ids = todos.map((t) => t.id);
      if (ids.length < 2) return { order: ids, reason: 'Nothing to reorder.' };

      const result = await callChatCompletion(config, PRIORITIZER_INSTRUCTIONS, todos, 0.2);
      const order = result?.order;
      const reason = result?.reason || 'Reordered by priority.';

      if (!Array.isArray(order)) {
        throw new Error('The AI returned an invalid ordering format.');
      }

      const given = new Set(ids);
      if (
        order.length !== ids.length ||
        new Set(order).size !== order.length ||
        !order.every((id) => given.has(id))
      ) {
        throw new Error('The AI returned an order that does not match your open todos, so nothing was changed.');
      }

      return { order, reason };
    },

    async fixGrammar({ title, notes }) {
      const result = await callChatCompletion(
        config,
        GRAMMAR_FIXER_INSTRUCTIONS,
        { title, notes: notes ?? '' },
        0.0
      );

      const newTitle = (result?.title || '').trim();
      if (!newTitle) {
        throw new Error('The AI returned an empty title, so nothing was changed.');
      }

      return {
        title: newTitle,
        notes: (result.notes || '').trim() || null,
      };
    },

    async breakdown({ title, notes, existingSubtasks = [] }) {
      const result = await callChatCompletion(
        config,
        BREAKDOWN_INSTRUCTIONS,
        { title, notes: notes ?? '', existingSubtasks },
        0.3
      );
      if (!Array.isArray(result?.steps)) {
        throw new Error('The AI returned an invalid breakdown format.');
      }
      const existingSet = new Set(existingSubtasks.map((s) => String(s).trim().toLowerCase()));
      const seen = new Set();
      const steps = [];
      for (const raw of result.steps) {
        const clean = String(raw || '').trim();
        const key = clean.toLowerCase();
        if (!clean || existingSet.has(key) || seen.has(key)) continue;
        seen.add(key);
        steps.push(clean);
        if (steps.length >= 8) break;
      }
      if (!steps.length) {
        throw new Error('The AI returned no actionable subtasks.');
      }
      return { steps };
    },

    async autoTag({ todos, tags }) {
      if (!todos?.length || !tags?.length) return { assignments: [] };
      const allowedTodoIds = new Set(todos.map((t) => t.id));
      const canonicalTagByLower = new Map(tags.map((t) => [t.name.toLowerCase(), t.name]));

      const result = await callChatCompletion(
        config,
        AUTO_TAG_INSTRUCTIONS,
        {
          todos: todos.map((t) => ({ id: t.id, title: t.title, notes: t.notes ?? '' })),
          tags: tags.map((t) => t.name),
        },
        0.1
      );
      const assignments = [];
      for (const entry of Array.isArray(result?.assignments) ? result.assignments : []) {
        if (!allowedTodoIds.has(entry?.todoId)) continue;
        const validTags = [];
        const seen = new Set();
        for (const rawName of Array.isArray(entry.tagNames) ? entry.tagNames : []) {
          const canonical = canonicalTagByLower.get(String(rawName).trim().toLowerCase());
          if (!canonical || seen.has(canonical)) continue;
          seen.add(canonical);
          validTags.push(canonical);
        }
        if (validTags.length > 0) {
          assignments.push({ todoId: entry.todoId, tagNames: validTags });
        }
      }
      return { assignments };
    },
  };
}
