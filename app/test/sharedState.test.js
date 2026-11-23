const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createOptimisticStore } = require('../src/context/optimisticStore.js');
const { filterAndFlattenRows, openFirst, updateTodo, moveIdToIndex, orderTags } = require('../src/context/todoState.js');
const { createTodoActions } = require('../src/context/todoActions.js');
const {
  normalizeConfig,
  serializeConfig,
  getActiveWorkspace,
  setActiveWorkspace,
  upsertWorkspace,
  removeWorkspace,
  nextWorkspaceId,
  extractWorkspaceUiState,
  mergeWorkspaceUiState,
} = require('../src/context/workspaceConfig.js');
const {
  parseInlineTags,
  toggleMarkdownChecklist,
  formatRelativeTime,
} = require('../src/utils/markdown.js');

describe('shared markdown helpers (Tier 2)', () => {
  it('parseInlineTags extracts #tag tokens and leaves numeric #123 refs intact', () => {
    assert.deepEqual(parseInlineTags('Fix issue #123 #bug #urgent'), {
      title: 'Fix issue #123',
      tags: ['bug', 'urgent'],
    });
    assert.deepEqual(parseInlineTags('#work Ship v0.9 #work #Work'), {
      title: 'Ship v0.9',
      tags: ['work'],
    });
    assert.deepEqual(parseInlineTags('#onlytag'), {
      title: '#onlytag',
      tags: [],
    });
  });

  it('toggleMarkdownChecklist toggles N-th task item outside fenced code blocks and keeps CRLF', () => {
    const md = [
      'Notes:',
      '```markdown',
      '- [ ] fake checkbox inside code',
      '```',
      '- [ ] First real',
      '1. [x] Second ordered',
      '> - [ ] Third quoted',
    ].join('\r\n');

    const step1 = toggleMarkdownChecklist(md, 0);
    assert.ok(step1.includes('```markdown\r\n- [ ] fake checkbox inside code'));
    assert.ok(step1.includes('- [x] First real'));

    const step2 = toggleMarkdownChecklist(step1, 1);
    assert.ok(step2.includes('1. [ ] Second ordered'));

    const step3 = toggleMarkdownChecklist(step2, 2);
    assert.ok(step3.includes('> - [x] Third quoted'));
  });

  it('formatRelativeTime formats ISO and SQL timestamps cleanly', () => {
    const now = Date.parse('2026-11-08T12:00:00Z');
    assert.equal(formatRelativeTime('2026-11-08T11:59:40Z', now), 'just now');
    assert.equal(formatRelativeTime('2026-11-08T11:45:00Z', now), '15m ago');
    assert.equal(formatRelativeTime('2026-11-08T09:00:00Z', now), '3h ago');
    assert.equal(formatRelativeTime('2026-11-05 12:00:00', now), '3d ago');
    assert.equal(formatRelativeTime('2026-09-10T12:00:00Z', now), 'Sep 10');
    assert.equal(formatRelativeTime('2025-09-10T12:00:00Z', now), 'Sep 10, 2025');
  });
});

describe('filterAndFlattenRows (Tier 2)', () => {
  const todos = [
    {
      id: 1,
      title: 'Deploy nginx proxy',
      done: false,
      notes: 'Check TLS cert',
      tags: [{ id: 10, name: 'ops' }, { id: 11, name: 'urgent' }],
      subtasks: [{ id: 101, todo_id: 1, title: 'Test reload', done: false }],
    },
    {
      id: 2,
      title: 'Buy milk',
      done: false,
      notes: '',
      tags: [],
      subtasks: [],
    },
    {
      id: 3,
      title: 'Archive release',
      done: true,
      notes: 'Done notes',
      tags: [{ id: 10, name: 'ops' }],
      subtasks: [],
    },
  ];
  const attachments = { 2: [{ id: 'a1', name: 'receipt.pdf', path: '/tmp/receipt.pdf' }] };

  it('supports #tag intersection, has:*, is:* operators, collapseAttachments, and collapseDoneSection', () => {
    const tagged = filterAndFlattenRows(todos, attachments, { filter: '#ops #urgent' });
    assert.deepEqual(
      tagged.filter((r) => r.kind === 'todo').map((r) => r.todo.id),
      [1]
    );

    const hasNotes = filterAndFlattenRows(todos, attachments, { filter: 'has:notes' });
    assert.deepEqual(
      hasNotes.filter((r) => r.kind === 'todo').map((r) => r.todo.id),
      [1, 3]
    );

    const hasFiles = filterAndFlattenRows(todos, attachments, { filter: 'has:files' });
    assert.deepEqual(
      hasFiles.filter((r) => r.kind === 'todo').map((r) => r.todo.id),
      [2]
    );

    const untaggedDone = filterAndFlattenRows(todos, attachments, { filter: 'is:untagged is:open' });
    assert.deepEqual(
      untaggedDone.filter((r) => r.kind === 'todo').map((r) => r.todo.id),
      [2]
    );

    const collapsedAtt = filterAndFlattenRows(todos, attachments, {
      collapsedTodoIds: new Set([2]),
      collapseAttachments: true,
    });
    assert.equal(collapsedAtt.some((r) => r.kind === 'attachment'), false);

    const collapsedDone = filterAndFlattenRows(todos, attachments, { collapseDoneSection: true });
    assert.equal(collapsedDone.some((r) => r.kind === 'todo' && r.todo.done), false);
  });
});

describe('todoState done ordering', () => {
  it('orders done todos with most recent completed_at first', () => {
    const list = [
      { id: 1, title: 'Open 1', done: false, position: 1, completed_at: null },
      { id: 2, title: 'Done older', done: true, position: 2, completed_at: '2026-11-10T10:00:00Z' },
      { id: 3, title: 'Done newer', done: true, position: 3, completed_at: '2026-11-10T12:00:00Z' },
      { id: 4, title: 'Open 2', done: false, position: 4, completed_at: null },
      { id: 5, title: 'Done newest', done: true, position: 5, completed_at: '2026-11-10T14:00:00Z' },
    ];
    const ordered = openFirst(list);
    assert.deepEqual(
      ordered.map((t) => t.id),
      [1, 4, 5, 3, 2] // open 1, 4 then done 5 (14:00), 3 (12:00), 2 (10:00)
    );
  });

  it('supports client-side sorting controls (oldest, position, alpha)', () => {
    const list = [
      { id: 10, title: 'Zebra', done: true, position: 3, completed_at: '2026-11-10T14:00:00Z' },
      { id: 20, title: 'Apple', done: true, position: 1, completed_at: '2026-11-10T10:00:00Z' },
      { id: 30, title: 'Mango', done: true, position: 2, completed_at: '2026-11-10T12:00:00Z' },
    ];

    // Oldest first
    const oldest = openFirst(list, 'oldest');
    assert.deepEqual(oldest.map((t) => t.id), [20, 30, 10]);

    // Position order
    const byPos = openFirst(list, 'position');
    assert.deepEqual(byPos.map((t) => t.id), [20, 30, 10]);

    // Alphabetical
    const byAlpha = openFirst(list, 'alpha');
    assert.deepEqual(byAlpha.map((t) => t.id), [20, 30, 10]); // Apple, Mango, Zebra

    // Filter and flatten with doneSortOrder
    const rows = filterAndFlattenRows(list, {}, { doneSortOrder: 'alpha' });
    assert.deepEqual(rows.map((r) => r.todo.title), ['Apple', 'Mango', 'Zebra']);
  });

  it('updateTodo moves newly completed todo to the top of done items', () => {
    const state = {
      todos: [
        { id: 1, title: 'Task 1', done: false, position: 1, completed_at: null },
        { id: 2, title: 'Task 2', done: false, position: 2, completed_at: null },
        { id: 3, title: 'Task 3', done: true, position: 3, completed_at: '2026-11-10T10:00:00Z' },
      ],
      tags: [],
    };
    const nextState = updateTodo(state, 1, { done: true });
    // Task 1 was just marked done, so it should be before Task 3 in the done list
    assert.deepEqual(
      nextState.todos.map((t) => t.id),
      [2, 1, 3] // open Task 2, then newly done Task 1, then older Task 3
    );
    assert.ok(nextState.todos.find((t) => t.id === 1).completed_at);
  });
});

describe('todoActions batch & Tier 2/3 operations', () => {
  it('supports clearCompleted, batchToggleDone, batchRemove, and aiFix onProgress with 1-step undo', async () => {
    let nextId = 100;
    const apiLog = [];
    let snapshot = {
      todos: [
        { id: 1, title: 'Open task', done: false, notes: 'fix me', tags: [], subtasks: [] },
        { id: 2, title: 'Done one', done: true, notes: null, tags: [], subtasks: [] },
        { id: 3, title: 'Done two', done: true, notes: null, tags: [], subtasks: [] },
      ],
      tags: [],
    };
    const store = createOptimisticStore({
      fetchSnapshot: async () => structuredClone(snapshot),
      onError: () => {},
    });
    await store.load();

    const call = async (method, url, body) => {
      apiLog.push({ method, url, body });
      if (method === 'POST' && url === '/todos') {
        const id = nextId++;
        const created = {
          id,
          title: body.title,
          notes: body.notes ?? null,
          done: false,
          tags: [],
          subtasks: [],
        };
        snapshot = { ...snapshot, todos: [...snapshot.todos, created] };
        return created;
      }
      if (method === 'PATCH' && url.startsWith('/todos/')) {
        const id = Number(url.split('/')[2]);
        snapshot = {
          ...snapshot,
          todos: snapshot.todos.map((t) => (t.id === id ? { ...t, ...body } : t)),
        };
        return snapshot.todos.find((t) => t.id === id);
      }
      if (method === 'DELETE' && url.startsWith('/todos/')) {
        const id = Number(url.split('/')[2]);
        snapshot = { ...snapshot, todos: snapshot.todos.filter((t) => t.id !== id) };
        return { ok: true };
      }
      if (method === 'POST' && url === '/todos/reorder') {
        const map = new Map(snapshot.todos.map((t) => [t.id, t]));
        const ordered = (body.ids || []).map((id) => map.get(id)).filter(Boolean);
        const rest = snapshot.todos.filter((t) => !body.ids.includes(t.id));
        snapshot = { ...snapshot, todos: [...ordered, ...rest] };
        return { ok: true };
      }
      return { ok: true };
    };

    const actions = createTodoActions({
      store,
      call,
      ai: {
        prioritize: async () => ({ order: [1], reason: '' }),
        fixGrammar: async ({ title, notes }) => ({ title: `${title}!`, notes }),
      },
      ui: {
        select: () => {},
        uncollapse: () => {},
        rows: () => [],
        activeTag: () => null,
      },
    });

    const msgClear = await actions.clearCompleted();
    assert.equal(msgClear, 'Cleared 2 completed tasks. u to undo.');
    assert.deepEqual(
      store.getState().todos.map((t) => t.id),
      [1]
    );

    await actions.undo();
    assert.equal(store.getState().todos.length, 3);

    await actions.batchToggleDone([store.getState().todos[0]], true);
    assert.equal(store.getState().todos[0].done, true);
    await actions.undo();
    assert.equal(store.getState().todos[0].done, false);

    const progress = [];
    const open = store.getState().todos.filter((t) => !t.done);
    await actions.aiFix(open, { onProgress: (d, t) => progress.push(`${d}/${t}`) });
    assert.deepEqual(progress, ['1/1']);
    assert.equal(store.getState().todos[0].title, 'Open task!');
    await actions.undo();
    assert.equal(store.getState().todos[0].title, 'Open task');
  });

  it('supports reorderTodos and batchApplyTags with 1-step undo', async () => {
    const opsTag = { id: 10, name: 'ops', color: '#7aa2f7' };
    const urgentTag = { id: 11, name: 'urgent', color: '#f7768e' };
    let snapshot = {
      todos: [
        { id: 1, title: 'First', done: false, notes: null, tags: [opsTag], subtasks: [] },
        { id: 2, title: 'Second', done: false, notes: null, tags: [], subtasks: [] },
        { id: 3, title: 'Third', done: false, notes: null, tags: [], subtasks: [] },
      ],
      tags: [opsTag, urgentTag],
    };
    const store = createOptimisticStore({
      fetchSnapshot: async () => structuredClone(snapshot),
      onError: () => {},
    });
    await store.load();

    const call = async (method, url, body) => {
      if (method === 'POST' && url === '/todos/reorder') {
        const map = new Map(snapshot.todos.map((t) => [t.id, t]));
        const ordered = (body.ids || []).map((id) => map.get(id)).filter(Boolean);
        const rest = snapshot.todos.filter((t) => !body.ids.includes(t.id));
        snapshot = { ...snapshot, todos: [...ordered, ...rest] };
        return { ok: true };
      }
      if (method === 'POST' && /^\/todos\/\d+\/tags$/.test(url)) {
        const todoId = Number(url.split('/')[2]);
        const tag = snapshot.tags.find((t) => t.id === body.tag);
        snapshot = {
          ...snapshot,
          todos: snapshot.todos.map((t) =>
            t.id === todoId && tag && !t.tags.some((x) => x.id === tag.id)
              ? { ...t, tags: [...t.tags, tag] }
              : t
          ),
        };
        return tag;
      }
      if (method === 'DELETE' && /^\/todos\/\d+\/tags\/\d+$/.test(url)) {
        const [, , todoIdStr, , tagIdStr] = url.split('/');
        const todoId = Number(todoIdStr);
        const tagId = Number(tagIdStr);
        snapshot = {
          ...snapshot,
          todos: snapshot.todos.map((t) =>
            t.id === todoId ? { ...t, tags: t.tags.filter((x) => x.id !== tagId) } : t
          ),
        };
        return { ok: true };
      }
      return { ok: true };
    };

    const actions = createTodoActions({
      store,
      call,
      ai: { prioritize: async () => ({}), fixGrammar: async (x) => x },
      ui: { select: () => {}, uncollapse: () => {}, rows: () => [], activeTag: () => null },
    });

    const msgReorder = await actions.reorderTodos([3, 1, 2]);
    assert.equal(msgReorder, 'Reordered. u to undo.');
    assert.deepEqual(
      store.getState().todos.map((t) => t.id),
      [3, 1, 2]
    );
    await actions.undo();
    assert.deepEqual(
      store.getState().todos.map((t) => t.id),
      [1, 2, 3]
    );

    const msgTag = await actions.batchApplyTags([
      { todoId: 1, tags: ['ops', 'unknown-tag'] },
      { todoId: 2, tags: ['OPS', 'urgent'] },
    ]);
    assert.equal(msgTag, 'Auto-tagged 1 task. u to undo.');
    assert.deepEqual(
      store.getState().todos.find((t) => t.id === 1).tags.map((t) => t.name),
      ['ops']
    );
    assert.deepEqual(
      store.getState().todos.find((t) => t.id === 2).tags.map((t) => t.name),
      ['ops', 'urgent']
    );

    await actions.undo();
    assert.deepEqual(
      store.getState().todos.find((t) => t.id === 2).tags,
      []
    );
  });

  it('supports archiveTag and unarchiveTag with 1-step undo', async () => {
    let snapshot = {
      todos: [{ id: 1, title: 'Tagged task', done: false, notes: null, tags: [{ id: 10, name: 'ops', archived: false }], subtasks: [] }],
      tags: [{ id: 10, name: 'ops', color: '#7aa2f7', position: 1, archived: false }],
    };
    const store = createOptimisticStore({ fetchSnapshot: async () => snapshot });
    await store.load();

    const patches = [];
    const call = async (method, url, body) => {
      if (method === 'PATCH' && url.startsWith('/tags/')) {
        patches.push({ url, body });
        const tagId = Number(url.split('/')[2]);
        snapshot = {
          ...snapshot,
          tags: snapshot.tags.map((t) => (t.id === tagId ? { ...t, ...body } : t)),
          todos: snapshot.todos.map((t) => ({
            ...t,
            tags: t.tags.map((x) => (x.id === tagId ? { ...x, ...body } : x)),
          })),
        };
        return snapshot.tags.find((t) => t.id === tagId);
      }
      return { ok: true };
    };

    const actions = createTodoActions({
      store,
      call,
      ai: { prioritize: async () => ({}), fixGrammar: async (x) => x },
      ui: { select: () => {}, uncollapse: () => {}, rows: () => [], activeTag: () => null },
    });

    const targetTag = store.getState().tags[0];
    const msgArchive = await actions.archiveTag(targetTag);
    assert.equal(msgArchive, 'Archived tag #ops. u to undo.');
    assert.equal(store.getState().tags[0].archived, true);
    assert.equal(store.getState().todos[0].tags[0].archived, true);
    assert.deepEqual(patches[patches.length - 1], { url: '/tags/10', body: { archived: true } });

    // Undo reverts archive
    await actions.undo();
    assert.equal(store.getState().tags[0].archived, false);
    assert.equal(store.getState().todos[0].tags[0].archived, false);

    // Unarchive tag
    await actions.archiveTag(targetTag);
    assert.equal(store.getState().tags[0].archived, true);
    const msgUnarchive = await actions.unarchiveTag(targetTag);
    assert.equal(msgUnarchive, 'Unarchived tag #ops. u to undo.');
    assert.equal(store.getState().tags[0].archived, false);
    assert.equal(store.getState().todos[0].tags[0].archived, false);
  });

  it('quick-add naming an archived tag unarchives it, and one undo archives it again', async () => {
    let snapshot = {
      todos: [],
      tags: [{ id: 10, name: 'old', color: '#7aa2f7', position: 1, archived: true }],
    };
    const store = createOptimisticStore({ fetchSnapshot: async () => snapshot });
    await store.load();

    const calls = [];
    const call = async (method, url, body) => {
      calls.push([method, url, body]);
      if (method === 'PATCH' && url.startsWith('/tags/')) {
        const tagId = Number(url.split('/')[2]);
        const patch = (t) => (t.id === tagId ? { ...t, ...body } : t);
        snapshot = {
          tags: snapshot.tags.map(patch),
          todos: snapshot.todos.map((t) => ({ ...t, tags: t.tags.map(patch) })),
        };
        return snapshot.tags.find((t) => t.id === tagId);
      }
      if (method === 'POST' && url === '/todos') {
        const tags = body.tags.map((id) => snapshot.tags.find((t) => t.id === id));
        const todo = { id: 1, title: body.title, done: false, notes: null, tags, subtasks: [] };
        snapshot = { ...snapshot, todos: [todo] };
        return todo;
      }
      if (method === 'DELETE' && url.startsWith('/todos/')) {
        snapshot = { ...snapshot, todos: [] };
      }
      return { ok: true };
    };

    const actions = createTodoActions({
      store,
      call,
      ai: { prioritize: async () => ({}), fixGrammar: async (x) => x },
      ui: { select: () => {}, uncollapse: () => {}, rows: () => [], activeTag: () => null },
    });

    await actions.add('Revisit', { tags: ['old'] });
    assert.equal(store.getState().tags[0].archived, false);
    assert.equal(store.getState().todos[0].tags[0].archived, false);
    assert.deepEqual(calls.slice(0, 2), [
      ['PATCH', '/tags/10', { archived: false }],
      ['POST', '/todos', { title: 'Revisit', tags: [10] }],
    ]);

    await actions.undo();
    assert.equal(store.getState().todos.length, 0);
    assert.equal(store.getState().tags[0].archived, true);
    assert.deepEqual(calls.at(-1), ['PATCH', '/tags/10', { archived: true }]);
  });

  it('moveTag steps over archived tags, and undo steps back', async () => {
    let snapshot = {
      todos: [],
      tags: [
        { id: 1, name: 'a', archived: false },
        { id: 2, name: 'old', archived: true },
        { id: 3, name: 'b', archived: false },
      ],
    };
    const store = createOptimisticStore({ fetchSnapshot: async () => snapshot });
    await store.load();
    const actions = createTodoActions({
      store,
      call: async (method, url, body) => {
        if (url === '/tags/reorder') {
          snapshot = { ...snapshot, tags: body.ids.map((id) => snapshot.tags.find((t) => t.id === id)) };
        }
        return { ok: true };
      },
      ai: { prioritize: async () => ({}), fixGrammar: async (x) => x },
      ui: { select: () => {}, uncollapse: () => {}, rows: () => [], activeTag: () => null },
    });
    const order = () => store.getState().tags.map((t) => t.id);

    await actions.moveTag({ id: 1 }, 1);
    assert.deepEqual(order(), [3, 2, 1]);
    await actions.undo();
    assert.deepEqual(order(), [1, 2, 3]);

    // Nothing unarchived lies beyond the last active tag.
    await actions.moveTag({ id: 3 }, 1);
    assert.deepEqual(order(), [1, 2, 3]);
  });

  it('moveIdToIndex and reorderTags reorder active tags, preserve archived tags, skip no-ops, and undo cleanly', async () => {
    assert.deepEqual(moveIdToIndex([1, 2, 3, 4], 1, 0), [1, 2, 3, 4]);
    assert.deepEqual(moveIdToIndex([1, 2, 3, 4], 1, 1), [1, 2, 3, 4]);
    assert.deepEqual(moveIdToIndex([1, 2, 3, 4], 1, 3), [2, 3, 1, 4]);
    assert.deepEqual(moveIdToIndex([1, 2, 3, 4], 1, 4), [2, 3, 4, 1]);
    assert.deepEqual(moveIdToIndex([1, 2, 3, 4], 4, 0), [4, 1, 2, 3]);
    assert.deepEqual(moveIdToIndex([1, 2, 3, 4], 3, 1), [1, 3, 2, 4]);

    let snapshot = {
      todos: [],
      tags: [
        { id: 1, name: 'alpha', archived: false },
        { id: 2, name: 'old', archived: true },
        { id: 3, name: 'beta', archived: false },
        { id: 4, name: 'gamma', archived: false },
      ],
    };
    assert.deepEqual(
      orderTags(snapshot, [4, 1, 3]).tags.map((t) => t.id),
      [4, 1, 3, 2]
    );

    const store = createOptimisticStore({ fetchSnapshot: async () => structuredClone(snapshot) });
    await store.load();
    const calls = [];
    const actions = createTodoActions({
      store,
      call: async (method, url, body) => {
        calls.push({ method, url, body });
        if (method === 'POST' && url === '/tags/reorder') {
          const map = new Map(snapshot.tags.map((t) => [t.id, t]));
          const ordered = (body.ids || []).map((id) => map.get(id)).filter(Boolean);
          const rest = snapshot.tags.filter((t) => !body.ids.includes(t.id));
          snapshot = { ...snapshot, tags: [...ordered, ...rest] };
        }
        return { ok: true };
      },
      ai: { prioritize: async () => ({}), fixGrammar: async (x) => x },
      ui: { select: () => {}, uncollapse: () => {}, rows: () => [], activeTag: () => null },
    });

    // Reorder active tags to [4, 1, 3] -> archived tag 2 stays at the tail
    const msg = await actions.reorderTags([4, 1, 3]);
    assert.equal(msg, 'Reordered tags. u to undo.');
    assert.deepEqual(
      store.getState().tags.map((t) => t.id),
      [4, 1, 3, 2]
    );
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { method: 'POST', url: '/tags/reorder', body: { ids: [4, 1, 3, 2] } });

    // No-op reorder emits no extra API request
    const noopMsg = await actions.reorderTags([4, 1, 3, 2]);
    assert.equal(noopMsg, undefined);
    assert.equal(calls.length, 1);

    // 1-step undo restores original order including archived tag position
    await actions.undo();
    assert.deepEqual(
      store.getState().tags.map((t) => t.id),
      [1, 2, 3, 4]
    );
  });

  it('undo of deleting an archived tag re-archives it on the server', async () => {
    const tag = { id: 10, name: 'ops', color: '#7aa2f7', position: 1, archived: true };
    const store = createOptimisticStore({ fetchSnapshot: async () => ({ todos: [], tags: [tag] }) });
    await store.load();
    const calls = [];
    const actions = createTodoActions({
      store,
      call: async (method, url, body) => {
        calls.push({ method, url, body });
        return method === 'POST' && url === '/tags' ? { ...body, id: 11, archived: false } : { ok: true };
      },
      ai: { prioritize: async () => ({}), fixGrammar: async (x) => x },
      ui: { select: () => {}, uncollapse: () => {}, rows: () => [], activeTag: () => null },
    });

    await actions.deleteTag(tag);
    await actions.undo();
    assert.ok(calls.some((c) => c.method === 'PATCH' && c.url === '/tags/11' && c.body.archived === true));
  });
});

describe('workspaceConfig helpers and client parity', () => {
  it('migrates legacy flat config into a Default workspace and preserves global prefs', () => {
    const cfg = normalizeConfig({
      baseUrl: 'https://todo.example.com',
      token: 'tok-123',
      autoSpawn: false,
      proxy: 'socks5://127.0.0.1:1080',
      theme: 'gruvbox-dark',
    });

    assert.equal(cfg.activeWorkspaceId, 'default');
    assert.equal(cfg.workspaces.length, 1);
    assert.deepEqual(cfg.workspaces[0], {
      id: 'default',
      name: 'Default',
      baseUrl: 'https://todo.example.com',
      token: 'tok-123',
      autoSpawn: false,
      proxy: 'socks5://127.0.0.1:1080',
    });
    assert.equal(cfg.baseUrl, 'https://todo.example.com');
    assert.equal(cfg.theme, 'gruvbox-dark');
  });

  it('supports adding, switching, removing, and serializing workspaces safely', () => {
    const initial = normalizeConfig({ baseUrl: 'http://127.0.0.1:8000' });
    const id2 = nextWorkspaceId(initial.workspaces);
    const withTwo = upsertWorkspace(
      initial,
      { id: id2, name: 'Work', baseUrl: 'https://work.example.com', token: 'w-tok' },
      {},
      { activate: true }
    );

    assert.equal(withTwo.workspaces.length, 2);
    assert.equal(withTwo.activeWorkspaceId, id2);
    assert.equal(getActiveWorkspace(withTwo).name, 'Work');
    assert.equal(withTwo.baseUrl, 'https://work.example.com');

    const backToDefault = setActiveWorkspace(withTwo, 'default');
    assert.equal(backToDefault.activeWorkspaceId, 'default');
    assert.equal(backToDefault.baseUrl, 'http://127.0.0.1:8000');

    // Removing the active workspace falls back to remaining workspace
    const afterRemove = removeWorkspace(withTwo, id2);
    assert.equal(afterRemove.workspaces.length, 1);
    assert.equal(afterRemove.activeWorkspaceId, 'default');

    // Cannot remove the last remaining workspace
    assert.throws(() => removeWorkspace(afterRemove, 'default'), /last remaining/);

    const serialized = serializeConfig(withTwo);
    assert.equal('baseUrl' in serialized, false);
    assert.equal(serialized.workspaces.length, 2);
  });

  it('extractWorkspaceUiState and mergeWorkspaceUiState isolate per-workspace state and migrate legacy keys', () => {
    const legacyRaw = {
      theme: 'gruvbox-dark',
      selectedTagId: 42,
      hideDone: true,
    };
    const migrated = extractWorkspaceUiState(legacyRaw, 'default', { selectedTagId: 'all', hideDone: false });
    assert.equal(migrated.theme, 'gruvbox-dark');
    assert.equal(migrated.selectedTagId, 42);
    assert.equal(migrated.hideDone, true);

    const written = mergeWorkspaceUiState(legacyRaw, { doneSectionCollapsed: true }, 'default');
    assert.equal('selectedTagId' in written, false);
    assert.equal('hideDone' in written, false);
    assert.equal(written.theme, 'gruvbox-dark');
    assert.deepEqual(written.workspaces.default, {
      selectedTagId: 42,
      hideDone: true,
      doneSectionCollapsed: true,
    });

    const otherWs = extractWorkspaceUiState(written, 'ws_2', { selectedTagId: 'all', hideDone: false });
    assert.equal(otherWs.theme, 'gruvbox-dark');
    assert.equal(otherWs.selectedTagId, 'all');
    assert.equal(otherWs.hideDone, false);
  });

  it('keeps shared context modules and drag hook identical between app/ and android-app/', () => {
    for (const file of ['optimisticStore.js', 'todoState.js', 'todoActions.js', 'workspaceConfig.js']) {
      const desktop = fs.readFileSync(path.resolve(__dirname, '../src/context', file), 'utf8');
      const android = fs.readFileSync(path.resolve(__dirname, '../../android-app/src/context', file), 'utf8');
      assert.equal(desktop, android, `${file} should be identical in app/ and android-app/`);
    }
    const desktopHook = fs.readFileSync(path.resolve(__dirname, '../src/hooks/useDragReorder.js'), 'utf8');
    const androidHook = fs.readFileSync(path.resolve(__dirname, '../../android-app/src/hooks/useDragReorder.js'), 'utf8');
    assert.equal(desktopHook, androidHook, 'useDragReorder.js should be identical in app/ and android-app/');
  });
});
