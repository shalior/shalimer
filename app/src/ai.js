// AI agents, run in the main process so the API key never reaches the renderer.
// The model's output is never trusted: a reorder must be an exact permutation
// of the ids it was given, and a grammar fix must keep a non-empty title.
const { createOpenAICompatible } = require('@ai-sdk/openai-compatible');
const { generateText, Output, wrapLanguageModel } = require('ai');
const { z } = require('zod');

const PRIORITIZER_INSTRUCTIONS = `You order a person's todo list by priority. You receive todos as JSON objects with an id, a title and optional notes.
Put urgent, time-sensitive, blocking and high-impact items first, quick wins next, and vague or someday items last.
Keep related items next to each other when that makes sense.
Return every id you were given exactly once, and no other ids.
You MUST output valid JSON matching this structure:
{
  "order": [1, 2],
  "reason": "One short sentence explaining the ordering."
}`;

const PrioritizerSchema = z.object({
  order: z.array(z.number().int()).describe('All todo ids, highest priority first.'),
  reason: z.string().describe('One short sentence explaining the ordering.'),
});

const GRAMMAR_FIXER_INSTRUCTIONS = `You fix spelling, grammar, capitalisation and punctuation in todo items. You receive a JSON object with a title and optional notes.
Keep the meaning, the language, the tone and the length. Do not add content, do not answer or complete the todo, and do not add a trailing full stop to a short title.
If nothing needs fixing, return the text unchanged. Return notes as an empty string when none were given.
You MUST output valid JSON matching this structure:
{
  "title": "Cleaned title string",
  "notes": "Cleaned notes string"
}`;

const GrammarFixerSchema = z.object({
  title: z.string(),
  notes: z.string(),
});

const BREAKDOWN_INSTRUCTIONS = `You break a task down into small, concrete, actionable subtasks. You receive a JSON object with a title, optional notes, and optional existingSubtasks.
Return 1 to 8 concise, directly actionable steps in logical execution order. Do not repeat existingSubtasks, and do not add vague filler.
You MUST output valid JSON matching this structure:
{
  "steps": ["First step", "Second step"]
}`;

const BreakdownSchema = z.object({
  steps: z.array(z.string()).min(1).max(8),
});

const AUTO_TAG_INSTRUCTIONS = `You categorize todo items using ONLY an existing set of allowed tags. You receive JSON { todos: [{ id, title, notes }], tags: [string] }.
Assign 0 to 2 matching tag names from the provided tags array to each todo. Never invent new tag names. Omit todos when no existing tag fits.
You MUST output valid JSON matching this structure:
{
  "assignments": [{ "todoId": 1, "tagNames": ["work"] }]
}`;

const AutoTagSchema = z.object({
  assignments: z.array(
    z.object({
      todoId: z.number().int(),
      tagNames: z.array(z.string()).max(3),
    })
  ),
});

function isUnsupportedResponseFormatError(err) {
  const status = err?.statusCode ?? err?.cause?.statusCode;
  if (status != null && status !== 400 && status !== 422) return false;
  const text = `${err?.message ?? ''} ${err?.responseBody ?? ''}`.toLowerCase();
  return (
    text.includes('response_format') ||
    text.includes('json_schema') ||
    text.includes('structured output')
  );
}

function extractJsonText(text) {
  let cleaned = String(text).trim();
  cleaned = cleaned.replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
  if (cleaned.startsWith('{') || cleaned.startsWith('[')) return cleaned;
  const fenced = cleaned.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/i);
  if (fenced) return fenced[1].trim();
  return cleaned;
}

const jsonFallbackMiddleware = {
  specificationVersion: 'v3',
  wrapGenerate: async ({ doGenerate }) => {
    const result = await doGenerate();
    return {
      ...result,
      content: result.content.map((part) =>
        part.type === 'text' ? { ...part, text: extractJsonText(part.text) } : part
      ),
      warnings: (result.warnings ?? []).filter(
        (w) => !(w.type === 'unsupported' && w.feature === 'responseFormat')
      ),
    };
  },
};

const MODEL_MODES = [
  { supportsStructuredOutputs: true, stripResponseFormat: false },
  { supportsStructuredOutputs: false, stripResponseFormat: false },
  { supportsStructuredOutputs: false, stripResponseFormat: true },
];

function createModel(config, fetch, { supportsStructuredOutputs, stripResponseFormat }) {
  const provider = createOpenAICompatible({
    name: 'openai-compatible',
    baseURL: config.url,
    apiKey: config.key,
    supportsStructuredOutputs,
    ...(stripResponseFormat && {
      transformRequestBody: ({ response_format, ...rest }) => rest,
    }),
    fetch,
  });
  const baseModel = provider(config.model);
  return supportsStructuredOutputs
    ? baseModel
    : wrapLanguageModel({ model: baseModel, middleware: jsonFallbackMiddleware });
}

function createAi(config, fetch) {
  const models = new Array(MODEL_MODES.length);
  let modeIndex = 0;

  function getModel(index) {
    models[index] ??= createModel(config, fetch, MODEL_MODES[index]);
    return models[index];
  }

  async function generate(system, prompt, temperature, schema) {
    while (true) {
      const attemptIndex = modeIndex;
      try {
        const result = await generateText({
          model: getModel(attemptIndex),
          system,
          prompt: JSON.stringify(prompt),
          temperature,
          output: Output.object({ schema }),
          abortSignal: AbortSignal.timeout(60_000),
        });
        return result.output;
      } catch (err) {
        if (isUnsupportedResponseFormatError(err) && attemptIndex + 1 < MODEL_MODES.length) {
          modeIndex = Math.max(modeIndex, attemptIndex + 1);
          continue;
        }
        throw new Error(`AI request failed: ${err.message}`);
      }
    }
  }

  return {
    /** Returns {order, reason} for the given open todos ({id, title, notes}). */
    async prioritize(todos) {
      const ids = todos.map((t) => t.id);
      if (ids.length < 2) return { order: ids, reason: 'Nothing to reorder.' };

      const { order, reason } = await generate(PRIORITIZER_INSTRUCTIONS, todos, 0.2, PrioritizerSchema);
      const given = new Set(ids);
      if (order.length !== ids.length || new Set(order).size !== order.length || !order.every((id) => given.has(id))) {
        throw new Error('The AI returned an order that does not match your open todos, so nothing was changed.');
      }
      return { order, reason };
    },

    /** Returns the fixed {title, notes}; empty notes become null. */
    async fixGrammar({ title, notes }) {
      const fixed = await generate(GRAMMAR_FIXER_INSTRUCTIONS, { title, notes: notes ?? '' }, 0, GrammarFixerSchema);
      const newTitle = fixed.title.trim();
      if (!newTitle) throw new Error('The AI returned an empty title, so nothing was changed.');
      return { title: newTitle, notes: fixed.notes.trim() || null };
    },

    /** Breaks a todo down into 1..8 validated concise subtask steps. */
    async breakdown({ title, notes, existingSubtasks = [] }) {
      const res = await generate(
        BREAKDOWN_INSTRUCTIONS,
        { title, notes: notes ?? '', existingSubtasks },
        0.3,
        BreakdownSchema
      );
      const existingSet = new Set(existingSubtasks.map((s) => String(s).trim().toLowerCase()));
      const seen = new Set();
      const steps = [];
      for (const raw of res.steps || []) {
        const clean = raw.trim();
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

    /** Maps untagged todos strictly onto existing tag names (rejects hallucinated tags/ids). */
    async autoTag({ todos, tags }) {
      if (!todos?.length || !tags?.length) return { assignments: [] };
      const allowedTodoIds = new Set(todos.map((t) => t.id));
      const canonicalTagByLower = new Map(tags.map((t) => [t.name.toLowerCase(), t.name]));

      const res = await generate(
        AUTO_TAG_INSTRUCTIONS,
        {
          todos: todos.map((t) => ({ id: t.id, title: t.title, notes: t.notes ?? '' })),
          tags: tags.map((t) => t.name),
        },
        0.1,
        AutoTagSchema
      );

      const assignments = [];
      for (const entry of res.assignments || []) {
        if (!allowedTodoIds.has(entry.todoId)) continue;
        const validTags = [];
        const seen = new Set();
        for (const rawName of entry.tagNames || []) {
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

module.exports = { createAi };
