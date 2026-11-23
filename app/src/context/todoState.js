// Pure helpers that return a changed copy of the store state ({ todos, tags }).
// Lists keep the backend's order: open todos before done ones (open by position, done by completion time).

const toCompletedTime = (dateStr) => {
  if (!dateStr) return 0;
  const normalized = typeof dateStr === 'string' && !dateStr.includes('T') ? dateStr.replace(' ', 'T') + 'Z' : dateStr;
  const t = new Date(normalized).getTime();
  return Number.isNaN(t) ? 0 : t;
};

export const compareDoneTodos = (a, b, sortMode = 'recent') => {
  if (sortMode === 'oldest') {
    const timeA = toCompletedTime(a.completed_at);
    const timeB = toCompletedTime(b.completed_at);
    if (timeA !== timeB) {
      if (!timeA) return 1;
      if (!timeB) return -1;
      return timeA - timeB;
    }
    if (a.position !== b.position) return (a.position ?? 0) - (b.position ?? 0);
    return (a.id ?? 0) - (b.id ?? 0);
  }

  if (sortMode === 'alpha') {
    const cmp = (a.title || '').localeCompare(b.title || '');
    if (cmp !== 0) return cmp;
    return (a.id ?? 0) - (b.id ?? 0);
  }

  if (sortMode === 'position') {
    if (a.position !== b.position) return (a.position ?? 0) - (b.position ?? 0);
    return (a.id ?? 0) - (b.id ?? 0);
  }

  // Default: 'recent' (newest completed first)
  const timeA = toCompletedTime(a.completed_at);
  const timeB = toCompletedTime(b.completed_at);
  if (timeA !== timeB) return timeB - timeA;
  if (a.position !== b.position) return (a.position ?? 0) - (b.position ?? 0);
  return (b.id ?? 0) - (a.id ?? 0);
};

export const openFirst = (todos, sortMode = 'recent') => [
  ...todos.filter((t) => !t.done),
  ...todos.filter((t) => t.done).sort((a, b) => compareDoneTodos(a, b, sortMode)),
];

const swap = (list, from, to) => {
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
};

export function insertAt(list, item, index) {
  const next = [...list];
  next.splice(Math.min(index, next.length), 0, item);
  return next;
}

// Ids the backend knows, in the order shown; for persisting a reorder.
export const savedIds = (list) => list.map((item) => item.id).filter((id) => id > 0);

// Tag filters and new-todo tags may name a tag by id or by name.
export const findTag = (tags, idOrName) =>
  tags.find((t) => String(t.id) === String(idOrName) || t.name === idOrName) || null;

// Archived tags stay in state, so the tag manager can list them, but are hidden
// everywhere else: tag lists, pickers, Alt+N slots and the tags on a todo.
export const unarchived = (tags) => (tags || []).filter((tag) => !tag.archived);

export function draftTodo(id, title, tags = []) {
  return {
    id,
    title,
    notes: null,
    done: false,
    tags,
    subtasks: [],
    created_at: new Date().toISOString(),
    completed_at: null,
  };
}

export function draftSubtask(id, todoId, title, notes = null) {
  return { id, todo_id: todoId, title, notes, done: false };
}

// Inserts open todos next to `anchor` ({ id, position: 'above' | 'below' }),
// or after the last open todo.
export function insertTodos(state, newTodos, anchor = null) {
  const todos = [...state.todos];
  const firstDone = todos.findIndex((t) => t.done);
  let at = firstDone >= 0 ? firstDone : todos.length;
  const target = anchor ? todos.findIndex((t) => t.id === anchor.id) : -1;
  if (target >= 0 && !todos[target].done) at = anchor.position === 'below' ? target + 1 : target;
  todos.splice(at, 0, ...newTodos);
  return { ...state, todos };
}

// Puts a todo back where it was, for undoing a delete.
export function restoreTodo(state, todo, index, sortMode = 'recent') {
  return { ...state, todos: openFirst(insertAt(state.todos, todo, index), sortMode) };
}

// `change` is an object of fields, or a function of the todo that returns one.
export function updateTodo(state, id, change, sortMode = 'recent') {
  let doneChanged = false;
  const todos = state.todos.map((t) => {
    if (t.id !== id) return t;
    const next = { ...t, ...(typeof change === 'function' ? change(t) : change) };
    if (next.done !== t.done) {
      doneChanged = true;
      next.completed_at = next.done ? new Date().toISOString() : null;
    }
    return next;
  });
  return { ...state, todos: doneChanged ? openFirst(todos, sortMode) : todos };
}

export function removeTodo(state, id) {
  return { ...state, todos: state.todos.filter((t) => t.id !== id) };
}

// Swaps a todo with its neighbour, if both are open or both are done.
export function moveTodo(state, id, delta) {
  const from = state.todos.findIndex((t) => t.id === id);
  const to = from + delta;
  const neighbour = state.todos[to];
  if (from < 0 || !neighbour || neighbour.done !== state.todos[from].done) return state;
  return { ...state, todos: swap(state.todos, from, to) };
}

// Orders todos like the backend's applyOrder: listed ids first, the rest after.
export function orderTodos(state, ids, sortMode = 'recent') {
  const rank = new Map(ids.map((id, i) => [id, i]));
  const at = (t) => rank.get(t.id) ?? ids.length;
  return { ...state, todos: openFirst([...state.todos].sort((a, b) => at(a) - at(b)), sortMode) };
}

export function reorderList(list, fromId, toId) {
  const from = list.indexOf(fromId);
  const to = list.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

// Moves `fromId` to the gap `insertIndex` (0..list.length) in `list`.
// Returns the original array reference when the move is a no-op.
export function moveIdToIndex(list, fromId, insertIndex) {
  const from = list.indexOf(fromId);
  if (from < 0) return list;
  const clamped = Math.max(0, Math.min(insertIndex, list.length));
  if (clamped === from || clamped === from + 1) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  const target = clamped > from ? clamped - 1 : clamped;
  next.splice(target, 0, moved);
  return next;
}

export function updateSubtasks(state, todoId, change) {
  return {
    ...state,
    todos: state.todos.map((t) => (t.id === todoId ? { ...t, subtasks: change(t.subtasks) } : t)),
  };
}

// Changes the subtask list of whichever todo holds subtask `id`.
const updateParentOf = (state, id, change) => ({
  ...state,
  todos: state.todos.map((t) => (t.subtasks.some((s) => s.id === id) ? { ...t, subtasks: change(t.subtasks) } : t)),
});

export function updateSubtask(state, id, change) {
  return updateParentOf(state, id, (subtasks) => subtasks.map((s) => (s.id === id ? { ...s, ...change } : s)));
}

export function removeSubtask(state, id) {
  return updateParentOf(state, id, (subtasks) => subtasks.filter((s) => s.id !== id));
}

export function moveSubtask(state, todoId, id, delta) {
  return updateSubtasks(state, todoId, (subtasks) => {
    const from = subtasks.findIndex((s) => s.id === id);
    const to = from + delta;
    return from < 0 || to < 0 || to >= subtasks.length ? subtasks : swap(subtasks, from, to);
  });
}

// Changes a tag in the tag list and on every todo that carries it.
export function updateTag(state, id, change) {
  const patch = (tag) => (tag.id === id ? { ...tag, ...change } : tag);
  return {
    tags: state.tags.map(patch),
    todos: state.todos.map((t) => ({ ...t, tags: t.tags.map(patch) })),
  };
}

export function removeTag(state, id) {
  return {
    tags: state.tags.filter((tag) => tag.id !== id),
    todos: state.todos.map((t) => ({ ...t, tags: t.tags.filter((tag) => tag.id !== id) })),
  };
}

// Swaps a tag with its nearest unarchived neighbour. Archived tags are hidden
// from the tag lists, so swapping with one would look like nothing happened.
export function moveTag(state, id, delta) {
  const from = state.tags.findIndex((tag) => tag.id === id);
  if (from < 0) return state;
  let to = from + delta;
  while (state.tags[to]?.archived) to += delta;
  if (to < 0 || to >= state.tags.length) return state;
  return { ...state, tags: swap(state.tags, from, to) };
}

// Orders tags like the backend's applyTagOrder: listed ids first, the rest after.
export function orderTags(state, ids) {
  const rank = new Map(ids.map((id, i) => [id, i]));
  const at = (t) => rank.get(t.id) ?? ids.length;
  return { ...state, tags: [...state.tags].sort((a, b) => at(a) - at(b)) };
}

export function addTodoTag(state, todoId, tag) {
  return updateTodo(state, todoId, (t) => (t.tags.some((x) => x.id === tag.id) ? {} : { tags: [...t.tags, tag] }));
}

export function removeTodoTag(state, todoId, tagId) {
  return updateTodo(state, todoId, (t) => ({ tags: t.tags.filter((x) => x.id !== tagId) }));
}

function parseFilterTokens(filter) {
  const rawTokens = (filter || '').trim().split(/\s+/).filter(Boolean);
  const tagFilters = [];
  const predicates = [];
  const textTerms = [];
  let explicitDoneQuery = false;

  for (const raw of rawTokens) {
    const low = raw.toLowerCase();
    if (low === 'has:notes' || low === 'has:desc') {
      predicates.push((t) => Boolean((t.notes && t.notes.trim()) || (t.subtasks || []).some((s) => s.notes && s.notes.trim())));
    } else if (low === 'has:subtasks') {
      predicates.push((t) => (t.subtasks || []).length > 0);
    } else if (low === 'has:files' || low === 'has:attachments') {
      predicates.push((_t, atts) => atts.length > 0);
    } else if (low === 'is:untagged') {
      predicates.push((t) => (t.tags || []).length === 0);
    } else if (low === 'is:done') {
      explicitDoneQuery = true;
      predicates.push((t) => Boolean(t.done));
    } else if (low === 'is:open') {
      predicates.push((t) => !t.done);
    } else if (low.startsWith('#') && low.length > 1) {
      tagFilters.push(low.slice(1));
    } else {
      textTerms.push(low);
    }
  }

  return { tagFilters, predicates, textTerms, explicitDoneQuery };
}

// Filters todos (supporting #tag, has:*, is:*, and plain-text queries) and flattens visible rows.
export function filterAndFlattenRows(
  todos,
  attachments = {},
  {
    hideDone = false,
    filter = '',
    selectedTagId = 'all',
    collapsedTodoIds = new Set(),
    collapseAttachments = false,
    collapseDoneSection = false,
    doneSortOrder = 'recent',
  } = {}
) {
  const { tagFilters, predicates, textTerms, explicitDoneQuery } = parseFilterTokens(filter);
  const rows = [];
  const list = openFirst(todos, doneSortOrder);

  for (const t of list) {
    if (hideDone && !explicitDoneQuery && t.done) continue;
    if (collapseDoneSection && !explicitDoneQuery && t.done) continue;

    if (selectedTagId !== 'all') {
      const hasSelectedTag = (t.tags || []).some(
        (tag) => String(tag.id) === String(selectedTagId) || tag.name === selectedTagId
      );
      if (!hasSelectedTag) continue;
    }

    const todoAtts = attachments[String(t.id)] || [];
    const subtasks = t.subtasks || [];

    if (tagFilters.length > 0) {
      const todoTagNames = (t.tags || []).map((tag) => tag.name.toLowerCase());
      const matchesAllTags = tagFilters.every((qt) =>
        todoTagNames.some((name) => name === qt || name.startsWith(qt))
      );
      if (!matchesAllTags) continue;
    }

    if (predicates.length > 0 && !predicates.every((fn) => fn(t, todoAtts))) {
      continue;
    }

    let matchesSub = false;
    if (textTerms.length > 0) {
      const matchesTerm = (term) => {
        const inTodo =
          t.title.toLowerCase().includes(term) ||
          (t.notes || '').toLowerCase().includes(term);
        const inSub = subtasks.some(
          (s) => s.title.toLowerCase().includes(term) || (s.notes || '').toLowerCase().includes(term)
        );
        const inAtt = todoAtts.some(
          (a) => a.name.toLowerCase().includes(term) || (a.path || '').toLowerCase().includes(term)
        );
        const inTag = (t.tags || []).some((tag) => tag.name.toLowerCase().includes(term));
        if (inSub) matchesSub = true;
        return inTodo || inSub || inAtt || inTag;
      };
      if (!textTerms.every(matchesTerm)) continue;
    }

    rows.push({ kind: 'todo', id: t.id, todo: t });

    const hasChildren = subtasks.length > 0 || (collapseAttachments && todoAtts.length > 0);
    const isCollapsed = hasChildren && collapsedTodoIds.has(t.id) && !(textTerms.length > 0 && matchesSub);

    if (!isCollapsed || !collapseAttachments) {
      for (const a of todoAtts) {
        rows.push({ kind: 'attachment', id: a.id, todo: t, attachment: a });
      }
    }

    if (!isCollapsed) {
      for (let sIdx = 0; sIdx < subtasks.length; sIdx++) {
        const s = subtasks[sIdx];
        rows.push({
          kind: 'subtask',
          id: s.id,
          todo: t,
          subtask: s,
          isLast: sIdx === subtasks.length - 1,
        });
      }
    }
  }

  return rows;
}
