import * as todoState from './todoState.js';

// Every change the UI can make to todos, subtasks and tags. Each one applies
// optimistically through the store, saves through `call(method, url, body)`,
// and registers its own undo. See optimisticStore.js for how ids, rollback and
// undo work.
//
// `ai` provides prioritize(todos) and fixGrammar({ title, notes }). `ui`
// connects the actions to the screen: select(kind, id) moves the selection,
// uncollapse(todoId) shows a todo's subtasks, activeTag() is the tag new todos
// get, rows() returns the visible rows, and the optional `files` keeps local
// attachments in step: take(todoId) removes and returns a todo's files,
// restore(todoId, files) puts them back.
export function createTodoActions({ store, call, ai, ui }) {
  const todos = () => store.getState().todos;

  const persistOrder = () => call('POST', '/todos/reorder', { ids: todoState.savedIds(todos()) });
  const persistTagOrder = () => call('POST', '/tags/reorder', { ids: todoState.savedIds(store.getState().tags) });
  const persistSubtaskOrder = (todoId) => {
    const parent = todos().find((t) => t.id === todoId);
    if (!parent) return;
    return call('POST', `/todos/${todoId}/subtasks/reorder`, { ids: todoState.savedIds(parent.subtasks) });
  };

  // Changes fields of one record; undo puts the previous values back.
  const patcher = (kind, url, update) => (id, change, previous) =>
    store.mutate({
      apply: (s, ref) => update(s, ref[kind](id), change),
      commit: (ref) => call('PATCH', `${url}/${ref[kind](id)}`, change),
      undo: {
        apply: (s, ref) => update(s, ref[kind](id), previous),
        commit: (ref) => call('PATCH', `${url}/${ref[kind](id)}`, previous),
      },
    });
  const patchTodo = patcher('todo', '/todos', todoState.updateTodo);
  const patchSubtask = patcher('subtask', '/subtasks', todoState.updateSubtask);
  const patchTag = patcher('tag', '/tags', todoState.updateTag);

  // Sets the archived flag of several tags, in state and on the backend.
  const setArchived = (s, ref, ids, archived) =>
    ids.reduce((acc, id) => todoState.updateTag(acc, ref.tag(id), { archived }), s);
  const saveArchived = async (ref, ids, archived) => {
    for (const id of ids) await call('PATCH', `/tags/${ref.tag(id)}`, { archived });
  };

  // Sets one field of a record; does nothing if it already has that value.
  const fieldSetter = (patch, field) => async (item, value) => {
    if (item[field] !== value) await patch(item.id, { [field]: value }, { [field]: item[field] });
  };

  // Moves a record one step with step(state, ref, delta); undo steps it back.
  // Does nothing at either end of its list.
  const shift = async (step, delta, persist) => {
    if (step(store.getState(), store.ref, delta) === store.getState()) return;
    await store.mutate({
      apply: (s, ref) => step(s, ref, delta),
      commit: persist,
      undo: { apply: (s, ref) => step(s, ref, -delta), commit: persist },
    });
  };

  const parentOf = (subtaskId) => todos().find((t) => t.subtasks.some((s) => s.id === subtaskId));

  // Todos

  function createTodos(titles, { relativeTo, position, tags: extraTags = [] } = {}) {
    const active = ui.activeTag();
    const stateTags = store.getState().tags;
    const tagObjs = [];
    const newDraftTags = [];
    // Archived tags named here come back, as the backend does for a tag name;
    // undo archives them again.
    const revived = [];
    const seenKeys = new Set();

    if (active) {
      seenKeys.add(active.name.toLowerCase());
      tagObjs.push(active);
    }

    for (const rawName of extraTags) {
      const name = String(rawName || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const known = stateTags.find((t) => t.name.toLowerCase() === key);
      if (known?.archived) {
        tagObjs.push({ ...known, archived: false });
        revived.push(known.id);
      } else if (known) {
        tagObjs.push(known);
      } else {
        const tempTag = { id: store.tempId(), name, color: '#7aa2f7' };
        tagObjs.push(tempTag);
        newDraftTags.push(tempTag);
      }
    }

    const drafts = titles.map((title) => todoState.draftTodo(store.tempId(), title, tagObjs));
    const anchor = relativeTo && (position === 'above' || position === 'below') ? { id: relativeTo.id, position } : null;
    ui.select('todo', drafts[drafts.length - 1].id);

    return store.mutate({
      apply: (s, ref) => {
        const nextTags = newDraftTags.reduce((acc, dt) => {
          const rid = ref.tag(dt.id);
          return acc.some((t) => t.id === rid || t.name.toLowerCase() === dt.name.toLowerCase())
            ? acc
            : [...acc, { ...dt, id: rid }];
        }, s.tags);
        const draftsWithRefs = drafts.map((d) => ({
          ...d,
          id: ref.todo(d.id),
          tags: d.tags.map((t) => ({ ...t, id: ref.tag(t.id) })),
        }));
        return todoState.insertTodos(
          setArchived({ ...s, tags: nextTags }, ref, revived, false),
          draftsWithRefs,
          anchor && { ...anchor, id: ref.todo(anchor.id) }
        );
      },
      commit: async (ref) => {
        await saveArchived(ref, revived, false);
        for (const d of drafts) {
          const tagPayload = d.tags.map((t) => {
            const rid = store.lookup('tag', t.id);
            return rid > 0 ? rid : t.name;
          });
          const body = tagPayload.length ? { title: d.title, tags: tagPayload } : { title: d.title };
          const todo = await call('POST', '/todos', body);
          ref.link('todo', d.id, todo.id);
          for (const dt of newDraftTags) {
            const createdTag = (todo.tags || []).find((t) => t.name.toLowerCase() === dt.name.toLowerCase());
            if (createdTag) ref.link('tag', dt.id, createdTag.id);
          }
        }
        if (anchor) await persistOrder();
      },
      undo: {
        apply: (s, ref) =>
          setArchived(drafts.reduce((acc, d) => todoState.removeTodo(acc, ref.todo(d.id)), s), ref, revived, true),
        commit: async (ref) => {
          for (const d of drafts) await call('DELETE', `/todos/${ref.todo(d.id)}`);
          await saveArchived(ref, revived, true);
        },
      },
    });
  }

  const add = async (title, options) => {
    await createTodos([title], options);
  };

  const createBatchTodos = async (titles, options) => {
    if (!titles?.length) return;
    await createTodos(titles, options);
    return `Created ${titles.length} todos. u to undo.`;
  };

  const edit = fieldSetter(patchTodo, 'title');
  const updateTodoNotes = fieldSetter(patchTodo, 'notes');

  // Marking a todo done selects the open todo below it, else the one above.
  const toggle = async (todo) => {
    if (!todo.done) {
      const visible = ui.rows().filter((r) => r.kind === 'todo' && !r.todo.done).map((r) => r.todo);
      const open = visible.some((t) => t.id === todo.id) ? visible : todos().filter((t) => !t.done);
      const i = open.findIndex((t) => t.id === todo.id);
      const next = i >= 0 && (open[i + 1] || open[i - 1]);
      if (next) ui.select('todo', next.id);
    }
    await patchTodo(todo.id, { done: !todo.done }, { done: todo.done });
  };

  const removeTodosBatch = async (targetTodos, labelFn) => {
    const snapshots = (targetTodos || [])
      .map((todo) => ({
        todo,
        index: todos().findIndex((t) => t.id === todo.id || t.id === store.lookup('todo', todo.id)),
        files: [],
      }))
      .filter((entry) => entry.index >= 0)
      .sort((a, b) => a.index - b.index);
    if (!snapshots.length) return null;

    for (const entry of snapshots) ui.uncollapse(entry.todo.id);

    await store.mutate({
      apply: (s, ref) =>
        snapshots.reduce((acc, entry) => todoState.removeTodo(acc, ref.todo(entry.todo.id)), s),
      commit: async (ref) => {
        for (const entry of snapshots) {
          await call('DELETE', `/todos/${ref.todo(entry.todo.id)}`);
          if (ui.files) entry.files = await ui.files.take(ref.todo(entry.todo.id));
        }
      },
      undo: {
        apply: (s, ref) =>
          snapshots.reduce(
            (acc, entry) => todoState.restoreTodo(acc, { ...entry.todo, id: ref.todo(entry.todo.id) }, entry.index),
            s
          ),
        commit: async (ref) => {
          for (const entry of snapshots) {
            const todo = entry.todo;
            const copy = await call('POST', '/todos', {
              title: todo.title,
              notes: todo.notes,
              tags: (todo.tags || []).map((t) => ref.tag(t.id)),
            });
            ref.link('todo', todo.id, copy.id);
            if (todo.done) await call('PATCH', `/todos/${copy.id}`, { done: true });
            for (const s of todo.subtasks || []) {
              const sub = await call('POST', `/todos/${copy.id}/subtasks`, { title: s.title, notes: s.notes });
              ref.link('subtask', s.id, sub.id);
              if (s.done) await call('PATCH', `/subtasks/${sub.id}`, { done: true });
            }
            if (entry.files.length && ui.files) await ui.files.restore(copy.id, entry.files);
          }
          await persistOrder();
        },
      },
    });
    return labelFn(snapshots.length);
  };

  const remove = async (todo) => {
    const id = todo.id;
    const index = todos().findIndex((t) => t.id === id);
    let files = [];
    ui.uncollapse(id);

    await store.mutate({
      apply: (s, ref) => todoState.removeTodo(s, ref.todo(id)),
      commit: async (ref) => {
        await call('DELETE', `/todos/${ref.todo(id)}`);
        if (ui.files) files = await ui.files.take(ref.todo(id));
      },
      undo: {
        apply: (s, ref) => todoState.restoreTodo(s, { ...todo, id: ref.todo(id) }, index),
        commit: async (ref) => {
          const copy = await call('POST', '/todos', {
            title: todo.title,
            notes: todo.notes,
            tags: todo.tags.map((t) => ref.tag(t.id)),
          });
          ref.link('todo', id, copy.id);
          if (todo.done) await call('PATCH', `/todos/${copy.id}`, { done: true });
          for (const s of todo.subtasks) {
            const sub = await call('POST', `/todos/${copy.id}/subtasks`, { title: s.title, notes: s.notes });
            ref.link('subtask', s.id, sub.id);
            if (s.done) await call('PATCH', `/subtasks/${sub.id}`, { done: true });
          }
          if (files.length) await ui.files.restore(copy.id, files);
          await persistOrder();
        },
      },
    });
    return 'Deleted. u to undo.';
  };

  const clearCompleted = async (targetTodos) => {
    const doneList = (targetTodos || todos()).filter((t) => t.done);
    if (!doneList.length) return 'No completed tasks to clear.';
    return removeTodosBatch(doneList, (n) => `Cleared ${n} completed ${n === 1 ? 'task' : 'tasks'}. u to undo.`);
  };

  const batchRemove = async (targetTodos) => {
    if (!targetTodos?.length) return null;
    return removeTodosBatch(targetTodos, (n) => `Deleted ${n} ${n === 1 ? 'task' : 'tasks'}. u to undo.`);
  };

  const batchToggleDone = async (targetTodos, doneValue) => {
    const items = (targetTodos || [])
      .map((t) => ({
        id: t.id,
        nextDone: typeof doneValue === 'boolean' ? doneValue : !t.done,
        prevDone: t.done,
      }))
      .filter((it) => it.nextDone !== it.prevDone);
    if (!items.length) return null;

    await store.mutate({
      apply: (s, ref) =>
        items.reduce((acc, it) => todoState.updateTodo(acc, ref.todo(it.id), { done: it.nextDone }), s),
      commit: async (ref) => {
        for (const it of items) await call('PATCH', `/todos/${ref.todo(it.id)}`, { done: it.nextDone });
      },
      undo: {
        apply: (s, ref) =>
          items.reduce((acc, it) => todoState.updateTodo(acc, ref.todo(it.id), { done: it.prevDone }), s),
        commit: async (ref) => {
          for (const it of items) await call('PATCH', `/todos/${ref.todo(it.id)}`, { done: it.prevDone });
        },
      },
    });
    return `Updated ${items.length} ${items.length === 1 ? 'task' : 'tasks'}. u to undo.`;
  };

  const batchAddTag = async (targetTodos, tagIdOrName) => {
    const stateTags = store.getState().tags;
    const known = todoState.findTag(stateTags, tagIdOrName);
    const tagId = known ? known.id : store.tempId();
    const draft = known || { id: tagId, name: String(tagIdOrName).trim(), color: '#7aa2f7' };
    if (!draft.name) return null;

    const toTag = (targetTodos || []).filter(
      (t) => !(t.tags || []).some((x) => (known ? x.id === known.id : x.name.toLowerCase() === draft.name.toLowerCase()))
    );
    if (!toTag.length) return `All selected tasks already have #${draft.name}.`;

    await store.mutate({
      apply: (s, ref) => {
        const resolvedTag = { ...draft, id: ref.tag(tagId) };
        const nextTags =
          known || s.tags.some((t) => t.id === resolvedTag.id) ? s.tags : [...s.tags, resolvedTag];
        return toTag.reduce((acc, t) => todoState.addTodoTag(acc, ref.todo(t.id), resolvedTag), {
          ...s,
          tags: nextTags,
        });
      },
      commit: async (ref) => {
        for (const t of toTag) {
          const rid = store.lookup('tag', tagId);
          const arg = rid > 0 ? rid : draft.name;
          const added = await call('POST', `/todos/${ref.todo(t.id)}/tags`, { tag: arg });
          if (rid < 0) ref.link('tag', tagId, added.id);
        }
      },
      undo: {
        apply: (s, ref) =>
          toTag.reduce((acc, t) => todoState.removeTodoTag(acc, ref.todo(t.id), ref.tag(tagId)), s),
        commit: async (ref) => {
          for (const t of toTag) {
            await call('DELETE', `/todos/${ref.todo(t.id)}/tags/${ref.tag(tagId)}`);
          }
        },
      },
    });
    return `Tagged ${toTag.length} ${toTag.length === 1 ? 'task' : 'tasks'} with #${draft.name}. u to undo.`;
  };

  const move = (todo, delta) => shift((s, ref, d) => todoState.moveTodo(s, ref.todo(todo.id), d), delta, persistOrder);

  const reorderTodos = async (orderedIds) => {
    const previous = todos().map((t) => t.id);
    if (!orderedIds?.length) return;
    await store.mutate({
      apply: (s, ref) => todoState.orderTodos(s, orderedIds.map(ref.todo)),
      commit: persistOrder,
      undo: {
        apply: (s, ref) => todoState.orderTodos(s, previous.map(ref.todo)),
        commit: persistOrder,
      },
    });
    return 'Reordered. u to undo.';
  };

  const batchApplyTags = async (assignments) => {
    // The AI is only offered unarchived tags; ignore any other name it returns.
    const allTags = todoState.unarchived(store.getState().tags);
    const pairs = [];
    const taggedTodoIds = new Set();

    for (const entry of assignments || []) {
      const targetTodo =
        entry.todo ||
        todos().find((t) => t.id === entry.todoId || t.id === store.lookup('todo', entry.todoId));
      if (!targetTodo) continue;
      for (const rawName of entry.tags || entry.tagNames || []) {
        const known = allTags.find((t) => t.name.toLowerCase() === String(rawName).toLowerCase());
        if (!known) continue;
        if ((targetTodo.tags || []).some((x) => x.id === known.id)) continue;
        pairs.push({ todoId: targetTodo.id, tag: known });
        taggedTodoIds.add(targetTodo.id);
      }
    }
    if (!pairs.length) return 'No new tags to apply.';

    await store.mutate({
      apply: (s, ref) =>
        pairs.reduce((acc, p) => todoState.addTodoTag(acc, ref.todo(p.todoId), { ...p.tag, id: ref.tag(p.tag.id) }), s),
      commit: async (ref) => {
        for (const p of pairs) {
          await call('POST', `/todos/${ref.todo(p.todoId)}/tags`, { tag: ref.tag(p.tag.id) });
        }
      },
      undo: {
        apply: (s, ref) =>
          pairs.reduce((acc, p) => todoState.removeTodoTag(acc, ref.todo(p.todoId), ref.tag(p.tag.id)), s),
        commit: async (ref) => {
          for (const p of pairs) {
            await call('DELETE', `/todos/${ref.todo(p.todoId)}/tags/${ref.tag(p.tag.id)}`);
          }
        },
      },
    });
    return `Auto-tagged ${taggedTodoIds.size} ${taggedTodoIds.size === 1 ? 'task' : 'tasks'}. u to undo.`;
  };

  // Subtasks

  function createSubtasks(parent, items) {
    const parentId = parent.id;
    const drafts = items.map(({ title, notes }) => todoState.draftSubtask(store.tempId(), parentId, title, notes ?? null));
    ui.uncollapse(parentId);
    ui.select('subtask', drafts[drafts.length - 1].id);

    return store.mutate({
      apply: (s, ref) =>
        todoState.updateSubtasks(s, ref.todo(parentId), (subs) => [
          ...subs,
          ...drafts.map((d) => ({ ...d, id: ref.subtask(d.id) })),
        ]),
      commit: async (ref) => {
        for (const d of drafts) {
          const body = d.notes != null ? { title: d.title, notes: d.notes } : { title: d.title };
          const sub = await call('POST', `/todos/${ref.todo(parentId)}/subtasks`, body);
          ref.link('subtask', d.id, sub.id);
        }
      },
      undo: {
        apply: (s, ref) => drafts.reduce((acc, d) => todoState.removeSubtask(acc, ref.subtask(d.id)), s),
        commit: async (ref) => {
          for (const d of drafts) await call('DELETE', `/subtasks/${ref.subtask(d.id)}`);
        },
      },
    });
  }

  const addSubtask = async (todo, title, notes = null) => {
    await createSubtasks(todo, [{ title, notes }]);
  };

  const createBatchSubtasks = async (parent, titles) => {
    if (!titles?.length || !parent) return;
    await createSubtasks(parent, titles.map((title) => ({ title })));
    return `Created ${titles.length} subtasks for "${parent.title}". u to undo.`;
  };

  const editSubtask = fieldSetter(patchSubtask, 'title');
  const updateSubtaskNotes = fieldSetter(patchSubtask, 'notes');

  const toggleSubtask = async (subtask) => {
    await patchSubtask(subtask.id, { done: !subtask.done }, { done: subtask.done });
  };

  const removeSubtask = async (subtask) => {
    const id = subtask.id;
    const current = store.lookup('subtask', id);
    const parent = parentOf(current);
    if (!parent) return;
    const parentId = parent.id;
    const index = parent.subtasks.findIndex((s) => s.id === current);

    await store.mutate({
      apply: (s, ref) => todoState.removeSubtask(s, ref.subtask(id)),
      commit: (ref) => call('DELETE', `/subtasks/${ref.subtask(id)}`),
      undo: {
        apply: (s, ref) =>
          todoState.updateSubtasks(s, ref.todo(parentId), (subs) =>
            todoState.insertAt(subs, { ...subtask, id: ref.subtask(id) }, index)
          ),
        commit: async (ref) => {
          const todoId = ref.todo(parentId);
          const sub = await call('POST', `/todos/${todoId}/subtasks`, { title: subtask.title, notes: subtask.notes });
          ref.link('subtask', id, sub.id);
          if (subtask.done) await call('PATCH', `/subtasks/${sub.id}`, { done: true });
          await persistSubtaskOrder(todoId);
        },
      },
    });
    return 'Deleted subtask. u to undo.';
  };

  const moveSubtask = (parentTodo, subtask, delta) =>
    shift(
      (s, ref, d) => todoState.moveSubtask(s, ref.todo(parentTodo.id), ref.subtask(subtask.id), d),
      delta,
      (ref) => persistSubtaskOrder(ref.todo(parentTodo.id))
    );

  // Tags

  const createTag = async (name, color) => {
    const id = store.tempId();
    const draft = { id, name, color };
    const tag = await store.mutate({
      apply: (s, ref) => ({ ...s, tags: [...s.tags, { ...draft, id: ref.tag(id) }] }),
      commit: async (ref) => {
        const created = await call('POST', '/tags', { name, color });
        ref.link('tag', id, created.id);
        return created;
      },
      undo: {
        apply: (s, ref) => todoState.removeTag(s, ref.tag(id)),
        commit: (ref) => call('DELETE', `/tags/${ref.tag(id)}`),
      },
    });
    return `Created tag #${tag.name}.`;
  };

  const updateTag = async (id, data) => {
    const existing = store.getState().tags.find((t) => t.id === id);
    if (!existing) return;
    const previous = {};
    for (const k of Object.keys(data)) {
      previous[k] = existing[k];
    }
    await patchTag(id, data, previous);
    return 'Updated tag.';
  };

  const archiveTag = async (tag) => {
    const existing = store.getState().tags.find((t) => t.id === tag.id);
    if (!existing) return;
    await patchTag(tag.id, { archived: true }, { archived: false });
    return `Archived tag #${existing.name}. u to undo.`;
  };

  const unarchiveTag = async (tag) => {
    const existing = store.getState().tags.find((t) => t.id === tag.id);
    if (!existing) return;
    await patchTag(tag.id, { archived: false }, { archived: true });
    return `Unarchived tag #${existing.name}. u to undo.`;
  };

  // Undo brings the tag back on the todos that had it.
  const deleteTag = async (tag) => {
    const id = tag.id;
    const index = store.getState().tags.findIndex((t) => t.id === id);
    const taggedIds = todos().filter((t) => t.tags.some((x) => x.id === id)).map((t) => t.id);

    await store.mutate({
      apply: (s, ref) => todoState.removeTag(s, ref.tag(id)),
      commit: (ref) => call('DELETE', `/tags/${ref.tag(id)}`),
      undo: {
        apply: (s, ref) => {
          const restored = { ...tag, id: ref.tag(id) };
          const withTag = { ...s, tags: todoState.insertAt(s.tags, restored, index) };
          return taggedIds.reduce((acc, todoId) => todoState.addTodoTag(acc, ref.todo(todoId), restored), withTag);
        },
        commit: async (ref) => {
          const created = await call('POST', '/tags', { name: tag.name, color: tag.color });
          ref.link('tag', id, created.id);
          if (tag.archived) await call('PATCH', `/tags/${created.id}`, { archived: true });
          await persistTagOrder();
          for (const todoId of taggedIds) await call('POST', `/todos/${ref.todo(todoId)}/tags`, { tag: created.id });
        },
      },
    });
    return `Deleted tag #${tag.name}. u to undo.`;
  };

  const moveTag = (tag, delta) => shift((s, ref, d) => todoState.moveTag(s, ref.tag(tag.id), d), delta, persistTagOrder);

  const reorderTags = async (orderedIds) => {
    if (!orderedIds?.length) return;
    const currentTags = store.getState().tags;
    const previous = currentTags.map((t) => t.id);
    const preview = todoState.orderTags(store.getState(), orderedIds.map(store.ref.tag));
    if (preview.tags.every((t, i) => t.id === currentTags[i]?.id)) return;
    await store.mutate({
      apply: (s, ref) => todoState.orderTags(s, orderedIds.map(ref.tag)),
      commit: persistTagOrder,
      undo: {
        apply: (s, ref) => todoState.orderTags(s, previous.map(ref.tag)),
        commit: persistTagOrder,
      },
    });
    return 'Reordered tags. u to undo.';
  };

  // Takes a tag id or a name; the backend creates a tag for an unknown name.
  const addTagToTodo = async (todo, tagIdOrName) => {
    const known = todoState.findTag(store.getState().tags, tagIdOrName);
    if (known && todo.tags.some((t) => t.id === known.id)) return;
    const tagId = known ? known.id : store.tempId();
    const draft = known || { id: tagId, name: String(tagIdOrName) };

    const tag = await store.mutate({
      apply: (s, ref) => todoState.addTodoTag(s, ref.todo(todo.id), { ...draft, id: ref.tag(tagId) }),
      commit: async (ref) => {
        const added = await call('POST', `/todos/${ref.todo(todo.id)}/tags`, { tag: known ? ref.tag(tagId) : tagIdOrName });
        if (!known) ref.link('tag', tagId, added.id);
        return added;
      },
      undo: {
        apply: (s, ref) => todoState.removeTodoTag(s, ref.todo(todo.id), ref.tag(tagId)),
        commit: (ref) => call('DELETE', `/todos/${ref.todo(todo.id)}/tags/${ref.tag(tagId)}`),
      },
    });
    return `Added #${tag.name} to "${todo.title}".`;
  };

  const removeTagFromTodo = async (todo, tagId) => {
    const tag = todo.tags.find((t) => t.id === tagId);
    if (!tag) return;
    await store.mutate({
      apply: (s, ref) => todoState.removeTodoTag(s, ref.todo(todo.id), ref.tag(tagId)),
      commit: (ref) => call('DELETE', `/todos/${ref.todo(todo.id)}/tags/${ref.tag(tagId)}`),
      undo: {
        apply: (s, ref) => todoState.addTodoTag(s, ref.todo(todo.id), { ...tag, id: ref.tag(tagId) }),
        commit: (ref) => call('POST', `/todos/${ref.todo(todo.id)}/tags`, { tag: ref.tag(tagId) }),
      },
    });
    return `Removed tag from "${todo.title}".`;
  };

  const toggleTodoTag = (todo, tagId) =>
    todo.tags.some((t) => t.id === tagId) ? removeTagFromTodo(todo, tagId) : addTagToTodo(todo, tagId);

  // AI

  const aiReorder = async () => {
    const before = todos();
    const open = before.filter((t) => !t.done).map(({ id, title, notes }) => ({ id, title, notes }));
    const result = await ai.prioritize(open);
    const previous = before.map((t) => t.id);
    await store.mutate({
      apply: (s, ref) => todoState.orderTodos(s, result.order.map(ref.todo)),
      commit: persistOrder,
      undo: { apply: (s, ref) => todoState.orderTodos(s, previous.map(ref.todo)), commit: persistOrder },
    });
    return result.reason ? `${result.reason} u to undo.` : 'Reordered.';
  };

  // Takes one todo, a list, or nothing for every open todo. One undo reverts all fixes.
  const aiFix = async (target, { onProgress } = {}) => {
    const list = target == null ? todos().filter((t) => !t.done) : [].concat(target);
    if (!list.length) return 'Nothing to fix.';

    const results = new Array(list.length);
    let nextIdx = 0;
    let completed = 0;
    const workerCount = Math.min(3, list.length);

    async function worker() {
      while (nextIdx < list.length) {
        const i = nextIdx++;
        const todo = list[i];
        const previous = { title: todo.title, notes: todo.notes };
        const fixed = await ai.fixGrammar(previous);
        completed++;
        onProgress?.(completed, list.length);
        if (fixed.title !== previous.title || fixed.notes !== previous.notes) {
          results[i] = { id: todo.id, fixed, previous };
        }
      }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    const fixes = results.filter(Boolean);
    if (!fixes.length) return 'Nothing to fix.';

    const patchAll = (key) => ({
      apply: (s, ref) => fixes.reduce((acc, f) => todoState.updateTodo(acc, ref.todo(f.id), f[key]), s),
      commit: async (ref) => {
        for (const f of fixes) await call('PATCH', `/todos/${ref.todo(f.id)}`, f[key]);
      },
    });
    await store.mutate({ ...patchAll('fixed'), undo: patchAll('previous') });
    return `Fixed ${fixes.length}. u to undo.`;
  };

  const aiFixSubtask = async (subtask) => {
    const fixed = await ai.fixGrammar({ title: subtask.title });
    if (fixed.title === subtask.title) return 'Nothing to fix.';
    await patchSubtask(subtask.id, { title: fixed.title }, { title: subtask.title });
    return 'Fixed subtask. u to undo.';
  };

  const undo = async () => ((await store.undo()) ? 'Undone' : 'Nothing to undo');

  return {
    add,
    createBatchTodos,
    edit,
    updateTodoNotes,
    toggle,
    remove,
    clearCompleted,
    batchRemove,
    batchToggleDone,
    batchAddTag,
    batchApplyTags,
    move,
    reorderTodos,
    addSubtask,
    createBatchSubtasks,
    editSubtask,
    updateSubtaskNotes,
    toggleSubtask,
    removeSubtask,
    moveSubtask,
    createTag,
    updateTag,
    archiveTag,
    unarchiveTag,
    deleteTag,
    moveTag,
    reorderTags,
    addTagToTodo,
    removeTagFromTodo,
    toggleTodoTag,
    aiReorder,
    aiFix,
    aiFixSubtask,
    undo,
  };
}
