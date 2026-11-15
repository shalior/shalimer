import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import { formatChecklist } from '../utils/markdown';
import { applyThemeToDocument, applyDensityToDocument } from '../utils/themes';
import { createOptimisticStore } from './optimisticStore';
import { createTodoActions } from './todoActions';
import { findTag, unarchived, filterAndFlattenRows } from './todoState';
import { normalizeConfig, getActiveWorkspace, setActiveWorkspace as withActiveWorkspace } from './workspaceConfig';

const TodoContext = createContext(null);

export function useTodo() {
  const ctx = useContext(TodoContext);
  if (!ctx) throw new Error('useTodo must be used within TodoProvider');
  return ctx;
}

// Unwraps a {data} / {error} reply from the main process.
async function unwrap(reply) {
  const res = await reply;
  if (res.error) throw Object.assign(new Error(res.error), { status: res.status });
  return res.data;
}

const call = (method, url, body) => unwrap(window.api.request(method, url, body));

const ai = {
  prioritize: (todos) => unwrap(window.api.prioritize(todos)),
  fixGrammar: (todo) => unwrap(window.api.fixGrammar(todo)),
  breakdown: (todo) =>
    window.api.breakdown
      ? unwrap(window.api.breakdown(todo))
      : Promise.reject(new Error('AI breakdown is unavailable.')),
  autoTag: (payload) =>
    window.api.autoTag
      ? unwrap(window.api.autoTag(payload))
      : Promise.reject(new Error('AI auto-tag is unavailable.')),
};

async function fetchSnapshot() {
  const [todos, tags] = await Promise.all([call('GET', '/todos'), call('GET', '/tags?include_archived=true').catch(() => [])]);
  return { todos, tags: tags || [] };
}

const keyOf = (row) => (row ? { kind: row.kind, id: row.id } : null);
const sameKey = (a, b) => a?.kind === b?.kind && a?.id === b?.id;

export function TodoProvider({ children }) {
  const showErrorRef = useRef(null);
  const [store] = useState(() =>
    createOptimisticStore({ fetchSnapshot, onError: (err) => showErrorRef.current(err) })
  );
  const { todos, tags } = useSyncExternalStore(store.subscribe, store.getState);
  const canUndo = useSyncExternalStore(store.subscribe, store.canUndo);
  const pendingCount = useSyncExternalStore(store.subscribe, store.pendingCount);

  const [selectedTagId, setSelectedTagId] = useState('all');
  const [prefixActive, setPrefixActive] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tagModal, setTagModal] = useState({ open: false, selectedTodoId: null, batchTodoIds: null });
  const [pasteModal, setPasteModal] = useState({
    open: false,
    items: [],
    targetKind: 'todo',
    targetTodo: null,
    position: null,
  });
  const [descModal, setDescModal] = useState({
    open: false,
    item: null,
    kind: 'todo', // 'todo' | 'subtask'
    mode: 'view', // 'view' | 'edit'
  });
  const [breakdownModal, setBreakdownModal] = useState({
    open: false,
    todo: null,
    steps: [],
    loading: false,
    error: '',
  });
  const [attachments, setAttachments] = useState({});
  // The selected row by identity, plus its last index to fall back on when it disappears.
  const [selection, setSelection] = useState({ key: null, index: 0 });
  const [hideDone, setHideDone] = useState(false);
  const [doneSectionCollapsed, setDoneSectionCollapsed] = useState(false);
  const [doneSortOrder, setDoneSortOrder] = useState('recent'); // recent | oldest | position | alpha
  const [collapsedTodoIds, setCollapsedTodoIds] = useState(() => new Set());
  const [inlineEdit, setInlineEdit] = useState(null); // { kind: 'todo' | 'subtask', id } | null
  const [visualMode, setVisualMode] = useState({ active: false, anchorId: null, selectedIds: new Set() });
  const [rankDeltas, setRankDeltas] = useState({});
  const [reorderReason, setReorderReason] = useState('');
  const [theme, setTheme] = useState('tokyo-night');
  const [omarchyTheme, setOmarchyTheme] = useState(null);
  const [density, setDensity] = useState('comfortable');
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [filter, setFilter] = useState('');
  const [mode, setMode] = useState('normal'); // normal | add | edit | add-subtask | edit-subtask | filter
  const [promptState, setPromptState] = useState({ value: '', placeholder: '', target: null });
  const [status, setStatus] = useState({ text: '', isError: false });
  const [helpOpen, setHelpOpen] = useState(false);
  const [info, setInfo] = useState({});
  const [configData, setConfigData] = useState(() => normalizeConfig(null));
  const [connectionStatus, setConnectionStatus] = useState({ connected: false, reconnecting: false, error: '' });
  const [configModal, setConfigModal] = useState({
    open: false,
    isInitialSetup: false,
    configInfo: null,
    notice: '',
  });
  const [stale, setStale] = useState(false); // backend changed while not idle

  const pendingDRef = useRef(false);
  const pendingClearDoneRef = useRef(false);
  const statusTimerRef = useRef(null);
  const rankTimerRef = useRef(null);
  const breakdownSeqRef = useRef(0);
  const uiStateLoadedRef = useRef(false);
  const visualActiveRef = useRef(false);
  visualActiveRef.current = visualMode.active;

  // Auto-clear prefix mode after 4 seconds of inactivity
  useEffect(() => {
    if (!prefixActive) return;
    const timer = setTimeout(() => {
      setPrefixActive(false);
      setStatus((prev) => (prev.text.startsWith('PREFIX') ? { text: '', isError: false } : prev));
    }, 4000);
    return () => clearTimeout(timer);
  }, [prefixActive]);

  // The tag filter falls back to all tasks while its tag is gone, e.g. deleted
  // or archived, however that happened: here, by undo, or on another client.
  const selectedTag = selectedTagId === 'all' ? null : findTag(tags, store.lookup('tag', selectedTagId));
  const activeTag = selectedTag && !selectedTag.archived ? selectedTag : null;
  const tagFilter = activeTag ? activeTag.id : 'all';
  const activeTags = useMemo(() => unarchived(tags), [tags]);

  // Compute visible rows based on filter, hideDone, tag & collapsed todos
  const visibleRows = useMemo(
    () =>
      filterAndFlattenRows(todos, attachments, {
        hideDone,
        filter,
        selectedTagId: tagFilter,
        collapsedTodoIds,
        collapseAttachments: true,
        collapseDoneSection: !hideDone && doneSectionCollapsed,
        doneSortOrder,
      }),
    [todos, attachments, hideDone, filter, tagFilter, collapsedTodoIds, doneSectionCollapsed, doneSortOrder]
  );

  const matchingDoneTodos = useMemo(() => {
    if (hideDone) return [];
    if (!doneSectionCollapsed) {
      return visibleRows.filter((r) => r.kind === 'todo' && r.todo.done).map((r) => r.todo);
    }
    return filterAndFlattenRows(todos, attachments, {
      hideDone: false,
      filter,
      selectedTagId: tagFilter,
      doneSortOrder,
    })
      .filter((r) => r.kind === 'todo' && r.todo.done)
      .map((r) => r.todo);
  }, [hideDone, doneSectionCollapsed, visibleRows, todos, attachments, filter, tagFilter, doneSortOrder]);

  // A row matches the selection by kind and id, following temporary ids to real ones.
  const indexOfSelection = useCallback((rows, { key, index }) => {
    const i = key
      ? rows.findIndex((r) => r.kind === key.kind && (r.id === key.id || r.id === store.lookup(key.kind, key.id)))
      : -1;
    return i >= 0 ? i : Math.max(0, Math.min(index, rows.length - 1));
  }, [store]);

  const selected = useMemo(() => indexOfSelection(visibleRows, selection), [indexOfSelection, visibleRows, selection]);
  const current = visibleRows[selected];

  const cursorIdxRef = useRef(selected);
  const lastRenderedSelRef = useRef(selected);
  if (lastRenderedSelRef.current !== selected) {
    lastRenderedSelRef.current = selected;
    cursorIdxRef.current = selected;
  }

  // References for latest values in callbacks
  const stateRef = useRef({});
  useEffect(() => {
    stateRef.current = {
      activeTag,
      selected,
      collapsedTodoIds,
      attachments,
      configModal,
      configData,
      visibleRows,
      visualMode,
      alwaysOnTop,
      theme,
      density,
      todos,
      tags,
    };
  });

  // Follow the row shown as selected, so the selection sticks to it when the
  // list changes. Skipped if the selection changed again since this render.
  useEffect(() => {
    const key = keyOf(current);
    if (selection.index === selected && sameKey(selection.key, key)) return;
    setSelection((prev) => (prev === selection ? { key, index: selected } : prev));
  }, [selection, current, selected]);

  const say = useCallback((text, isError = false) => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatus({ text, isError });
    if (text && !isError && !text.startsWith('PREFIX') && !/…$/.test(text)) {
      statusTimerRef.current = setTimeout(() => {
        setStatus((prev) => (prev.text === text ? { text: '', isError: false } : prev));
        statusTimerRef.current = null;
      }, 3500);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      if (rankTimerRef.current) clearTimeout(rankTimerRef.current);
    };
  }, []);

  // Takes an index or an updater of the current index, like a state setter.
  const setSelectedIdx = useCallback((updater) => {
    setSelection((prev) => {
      const rows = stateRef.current.visibleRows || [];
      const next = typeof updater === 'function' ? updater(indexOfSelection(rows, prev)) : updater;
      cursorIdxRef.current = next;
      return { key: keyOf(rows[next]), index: next };
    });
  }, [indexOfSelection]);

  const navigateSelection = useCallback((updater, extendVisual = false) => {
    const rows = stateRef.current.visibleRows || [];
    const maxIdx = Math.max(0, rows.length - 1);
    const cur = Math.max(0, Math.min(cursorIdxRef.current, maxIdx));
    const rawNext = typeof updater === 'function' ? updater(cur) : updater;
    const next = Math.max(0, Math.min(rawNext, maxIdx));
    cursorIdxRef.current = next;
    setSelection({ key: keyOf(rows[next]), index: next });
    if (extendVisual) {
      setVisualMode((prev) => {
        if (!prev.active) return prev;
        const targetId = rows[next]?.todo?.id;
        if (targetId === undefined || targetId === null) return prev;
        const ordered = [];
        const seen = new Set();
        for (const r of rows) {
          if (r.kind === 'todo' && !seen.has(r.todo.id)) {
            seen.add(r.todo.id);
            ordered.push(r.todo.id);
          }
        }
        const resolvedAnchor = prev.anchorId ?? targetId;
        const a = ordered.indexOf(resolvedAnchor);
        const b = ordered.indexOf(targetId);
        if (a === -1 || b === -1) return { ...prev, selectedIds: new Set([targetId]) };
        const start = Math.min(a, b);
        const end = Math.max(a, b);
        return { active: true, anchorId: resolvedAnchor, selectedIds: new Set(ordered.slice(start, end + 1)) };
      });
    }
  }, []);

  const selectItem = useCallback((kind, id) => {
    setSelection((prev) => ({ key: { kind, id }, index: indexOfSelection(stateRef.current.visibleRows || [], prev) }));
  }, [indexOfSelection]);

  const startInlineEdit = useCallback((kind, id) => {
    setInlineEdit({ kind, id });
  }, []);

  const stopInlineEdit = useCallback(() => {
    setInlineEdit(null);
  }, []);

  const closeAllOverlays = useCallback(() => {
    setMode('normal');
    setInlineEdit(null);
    setHelpOpen(false);
    setPrefixActive(false);
    setTagPickerOpen(false);
    setWorkspaceModalOpen(false);
    setPaletteOpen(false);
    setPasteModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setTagModal((prev) => (prev.open ? { ...prev, open: false, batchTodoIds: null } : prev));
    setDescModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setBreakdownModal((prev) => (prev.open ? { ...prev, open: false, todo: null, steps: [], loading: false, error: '' } : prev));
  }, []);

  const openPalette = useCallback(() => {
    closeAllOverlays();
    setPaletteOpen(true);
  }, [closeAllOverlays]);

  const closePalette = useCallback(() => {
    setPaletteOpen(false);
  }, []);

  const openWorkspaceModal = useCallback(() => {
    closeAllOverlays();
    setStatus((prev) => (prev.text.startsWith('PREFIX') ? { text: '', isError: false } : prev));
    setWorkspaceModalOpen(true);
  }, [closeAllOverlays]);

  const closeWorkspaceModal = useCallback(() => {
    setWorkspaceModalOpen(false);
  }, []);

  const openConfigModal = useCallback(({ isInitialSetup = false, configInfo = null, notice = '' } = {}) => {
    closeAllOverlays();
    setConfigModal({
      open: true,
      isInitialSetup,
      configInfo,
      notice,
    });
  }, [closeAllOverlays]);

  const closeConfigModal = useCallback(() => {
    if (stateRef.current.configModal.isInitialSetup) return;
    setConfigModal((prev) => ({ ...prev, open: false, notice: '' }));
  }, []);

  const openTagPicker = useCallback(() => {
    closeAllOverlays();
    setStatus((prev) => (prev.text.startsWith('PREFIX') ? { text: '', isError: false } : prev));
    setTagPickerOpen(true);
  }, [closeAllOverlays]);

  const closeTagPicker = useCallback(() => {
    setTagPickerOpen(false);
  }, []);

  const openPasteModal = useCallback(
    ({ items, targetKind = 'todo', targetTodo = null, position = null }) => {
      closeAllOverlays();
      setPasteModal({
        open: true,
        items,
        targetKind,
        targetTodo,
        position,
      });
    },
    [closeAllOverlays]
  );

  const closePasteModal = useCallback(() => {
    setPasteModal({
      open: false,
      items: [],
      targetKind: 'todo',
      targetTodo: null,
      position: null,
    });
  }, []);

  const openTagModal = useCallback((selectedTodoId = null, batchTodoIds = null) => {
    closeAllOverlays();
    setTagModal({ open: true, selectedTodoId, batchTodoIds });
  }, [closeAllOverlays]);

  const closeTagModal = useCallback(() => {
    setTagModal({ open: false, selectedTodoId: null, batchTodoIds: null });
  }, []);

  const openDescModal = useCallback((item, kind = 'todo', initialMode = 'view') => {
    closeAllOverlays();
    setDescModal({ open: true, item, kind, mode: initialMode });
  }, [closeAllOverlays]);

  const closeDescModal = useCallback(() => {
    setDescModal((prev) => ({ ...prev, open: false, item: null }));
  }, []);

  const openBreakdownModal = useCallback((todo) => {
    if (!todo) return;
    closeAllOverlays();
    const seq = ++breakdownSeqRef.current;
    setBreakdownModal({ open: true, todo, steps: [], loading: true, error: '' });
    ai.breakdown({
      title: todo.title,
      notes: todo.notes || '',
      existingSubtasks: (todo.subtasks || []).map((s) => s.title),
    })
      .then((res) => {
        if (breakdownSeqRef.current !== seq) return;
        setBreakdownModal((prev) =>
          prev.open ? { ...prev, steps: res.steps || [], loading: false, error: '' } : prev
        );
      })
      .catch((err) => {
        if (breakdownSeqRef.current !== seq) return;
        setBreakdownModal((prev) =>
          prev.open ? { ...prev, steps: [], loading: false, error: err?.message || 'AI breakdown failed' } : prev
        );
      });
  }, [closeAllOverlays]);

  const closeBreakdownModal = useCallback(() => {
    breakdownSeqRef.current++;
    setBreakdownModal({ open: false, todo: null, steps: [], loading: false, error: '' });
  }, []);

  const showError = useCallback((err) => {
    if (err.status === 401) {
      openConfigModal({ notice: `${err.message} Enter a valid access token.` });
    } else {
      say(err.message, true);
    }
  }, [openConfigModal, say]);
  showErrorRef.current = showError;

  const refreshAttachments = useCallback(async () => {
    setAttachments((await window.api.getAttachments()) || {});
  }, []);

  const load = useCallback(async () => {
    await Promise.all([store.load(), refreshAttachments()]);
  }, [store, refreshAttachments]);

  // Changes are saved and reloaded by the store, so run only reports the outcome.
  const run = useCallback(async (label, action) => {
    if (label) say(label);
    try {
      const message = await action();
      say(message || '');
    } catch (err) {
      showError(err);
    }
  }, [say, showError]);

  const refreshData = useCallback(() => run('Refreshing…', async () => {
    await load();
    return 'Refreshed.';
  }), [run, load]);

  const uncollapseTodo = useCallback((todoId) => {
    setCollapsedTodoIds((prev) => {
      if (!prev.has(todoId)) return prev;
      const next = new Set(prev);
      next.delete(todoId);
      return next;
    });
  }, []);

  const actions = useMemo(() => createTodoActions({
    store,
    call,
    ai,
    ui: {
      select: selectItem,
      uncollapse: uncollapseTodo,
      rows: () => stateRef.current.visibleRows || [],
      activeTag: () => stateRef.current.activeTag,
      files: {
        async take(todoId) {
          const all = { ...((await window.api.getAttachments()) || {}) };
          const files = all[String(todoId)] || [];
          if (!files.length) return files;
          delete all[String(todoId)];
          await window.api.saveAllAttachments(all);
          setAttachments(all);
          return files;
        },
        async restore(todoId, files) {
          setAttachments(await window.api.addAttachments(todoId, files.map((a) => a.path)));
        },
      },
    },
  }), [store, selectItem, uncollapseTodo]);

  const updateSelectionAfterCollapse = useCallback((nextCollapsed, targetSelect) => {
    setCollapsedTodoIds(nextCollapsed);
    if (targetSelect) selectItem(targetSelect.kind, targetSelect.id);
  }, [selectItem]);

  const toggleCollapse = useCallback((todoId) => {
    const cur = stateRef.current;
    const curItem = cur.visibleRows[cur.selected];
    const targetId = todoId ?? curItem?.todo?.id;

    if (targetId === undefined || targetId === null) {
      say('Select a task to collapse subtasks');
      return;
    }

    const targetTodo = store.getState().todos.find((t) => t.id === targetId);
    const hasSubtasks = Boolean(targetTodo?.subtasks?.length);
    const hasAtts = ((cur.attachments || {})[String(targetId)] || []).length > 0;
    if (!targetTodo || (!hasSubtasks && !hasAtts)) {
      say('No subtasks to collapse. Press s to add one.');
      return;
    }

    const wasCollapsed = cur.collapsedTodoIds.has(targetId);
    const nextCollapsed = new Set(cur.collapsedTodoIds);
    const childNoun = hasSubtasks ? 'subtasks' : 'attachments';

    if (wasCollapsed) {
      nextCollapsed.delete(targetId);
      say(`Expanded ${childNoun} for "${targetTodo.title}"`);
    } else {
      nextCollapsed.add(targetId);
      say(`Collapsed ${childNoun} for "${targetTodo.title}"`);
    }

    const targetSelect =
      !wasCollapsed && (curItem?.kind === 'subtask' || curItem?.kind === 'attachment') && curItem.todo.id === targetId
        ? { kind: 'todo', id: targetId }
        : null;

    updateSelectionAfterCollapse(nextCollapsed, targetSelect);
  }, [say, store, updateSelectionAfterCollapse]);

  const toggleAllCollapse = useCallback(() => {
    const cur = stateRef.current;
    const attsMap = cur.attachments || {};
    const collapsibleTodos = store.getState().todos.filter(
      (t) => (t.subtasks && t.subtasks.length > 0) || (attsMap[String(t.id)] || []).length > 0
    );

    if (collapsibleTodos.length === 0) {
      say('No subtasks to collapse');
      return;
    }

    const anyExpanded = collapsibleTodos.some(
      (t) => !cur.collapsedTodoIds.has(t.id)
    );

    const nextCollapsed = new Set(cur.collapsedTodoIds);
    if (anyExpanded) {
      for (const t of collapsibleTodos) {
        nextCollapsed.add(t.id);
      }
      say('Collapsed all subtasks');
    } else {
      for (const t of collapsibleTodos) {
        nextCollapsed.delete(t.id);
      }
      say('Expanded all subtasks');
    }

    const curItem = cur.visibleRows[cur.selected];
    const targetSelect =
      anyExpanded && (curItem?.kind === 'subtask' || curItem?.kind === 'attachment')
        ? { kind: 'todo', id: curItem.todo.id }
        : null;

    updateSelectionAfterCollapse(nextCollapsed, targetSelect);
  }, [say, store, updateSelectionAfterCollapse]);

  const selectTagBySlot = useCallback((num) => {
    if (num === 1 || num === 0) {
      setSelectedTagId('all');
      say('Filter: All tasks');
      return;
    }
    const tagIdx = num - 2;
    const targetTag = unarchived(store.getState().tags)[tagIdx];
    if (targetTag) {
      setSelectedTagId(targetTag.id);
      say(`Filter: #${targetTag.name}`);
    } else {
      say(`Tag ${num} is not configured.`);
    }
  }, [say, store]);

  // Attachment Actions: local files keyed by todo id. They wait their turn
  // behind pending changes, so a todo that is still being created gets its real id.
  const attachFiles = useCallback(async (todo, filePaths) => {
    if (!filePaths || !filePaths.length) return;
    const addedPaths = [...filePaths];
    await store.mutate({
      commit: async (ref) => {
        setAttachments(await window.api.addAttachments(ref.todo(todo.id), addedPaths));
      },
      undo: {
        commit: async (ref) => {
          const todoId = ref.todo(todo.id);
          let all = (await window.api.getAttachments()) || {};
          for (const a of all[String(todoId)] || []) {
            if (addedPaths.includes(a.path)) all = await window.api.removeAttachment(todoId, a.id);
          }
          setAttachments(all);
        },
      },
    });
    return `Attached ${filePaths.length} document${filePaths.length > 1 ? 's' : ''}. u to undo.`;
  }, [store]);

  const attachDocument = useCallback(async (todo) => {
    const paths = await window.api.pickAttachments();
    if (!paths || !paths.length) return;
    return attachFiles(todo, paths);
  }, [attachFiles]);

  const removeAttachment = useCallback(async (todo, attachment) => {
    await store.mutate({
      commit: async (ref) => {
        setAttachments(await window.api.removeAttachment(ref.todo(todo.id), attachment.id));
      },
      undo: {
        commit: async (ref) => {
          setAttachments(await window.api.addAttachments(ref.todo(todo.id), [attachment.path]));
        },
      },
    });
    return `Removed attachment "${attachment.name}". u to undo.`;
  }, [store]);

  const openAttachmentFile = useCallback(async (attachment) => {
    const res = await window.api.openAttachment(attachment.path);
    if (res?.error) {
      say(`Failed to open: ${res.error}`, true);
    } else {
      say(`Opened ${attachment.name}`);
    }
  }, [say]);

  const copyTodo = useCallback(async (todo, withSubtasks = false) => {
    const subtasks = withSubtasks ? todo.subtasks || [] : [];
    await window.api.writeClipboard(formatChecklist(todo, subtasks));
    const n = subtasks.length;
    say(n ? `Copied todo with ${n} subtask${n > 1 ? 's' : ''}` : 'Copied todo');
  }, [say]);

  const copySubtask = useCallback(async (subtask) => {
    await window.api.writeClipboard(formatChecklist(subtask));
    say('Copied subtask');
  }, [say]);

  const exitVisualMode = useCallback(() => {
    visualActiveRef.current = false;
    setVisualMode({ active: false, anchorId: null, selectedIds: new Set() });
  }, []);

  const visibleTodosFromRows = (rows) => {
    const todos = [];
    const seen = new Set();
    for (const r of rows || []) {
      if (r.kind === 'todo' && !seen.has(r.todo.id)) {
        seen.add(r.todo.id);
        todos.push(r.todo);
      }
    }
    return todos;
  };

  const visibleTodoIdsFromRows = (rows) => visibleTodosFromRows(rows).map((t) => t.id);

  const enterVisualMode = useCallback((todoId) => {
    const rows = stateRef.current.visibleRows || [];
    const id = todoId ?? rows[cursorIdxRef.current]?.todo?.id ?? rows[stateRef.current.selected]?.todo?.id;
    if (id === undefined || id === null) return;
    const willActivate = !visualActiveRef.current;
    visualActiveRef.current = willActivate;
    setVisualMode(
      willActivate
        ? { active: true, anchorId: id, selectedIds: new Set([id]) }
        : { active: false, anchorId: null, selectedIds: new Set() }
    );
  }, []);

  const extendVisualToRow = useCallback((rowIdx) => {
    setVisualMode((prev) => {
      if (!prev.active) return prev;
      const rows = stateRef.current.visibleRows || [];
      const clampedIdx = Math.max(0, Math.min(rowIdx, rows.length - 1));
      const targetId = rows[clampedIdx]?.todo?.id;
      if (targetId === undefined || targetId === null) return prev;
      const ordered = visibleTodoIdsFromRows(rows);
      const resolvedAnchor = prev.anchorId ?? targetId;
      const a = ordered.indexOf(resolvedAnchor);
      const b = ordered.indexOf(targetId);
      if (a === -1 || b === -1) return { ...prev, selectedIds: new Set([targetId]) };
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      return { active: true, anchorId: resolvedAnchor, selectedIds: new Set(ordered.slice(start, end + 1)) };
    });
  }, []);

  const selectAllVisibleVisual = useCallback(() => {
    const ordered = visibleTodoIdsFromRows(stateRef.current.visibleRows || []);
    if (!ordered.length) return;
    visualActiveRef.current = true;
    setVisualMode({ active: true, anchorId: ordered[0], selectedIds: new Set(ordered) });
  }, []);

  const isVisualActive = useCallback(() => visualActiveRef.current, []);

  const toggleVisualTodo = useCallback((todoId, { range = false } = {}) => {
    if (todoId === undefined || todoId === null) return;
    const rows = stateRef.current.visibleRows || [];
    const ordered = visibleTodoIdsFromRows(rows);
    setVisualMode((prev) => {
      if (range) {
        const anchor = prev.anchorId ?? rows[stateRef.current.selected]?.todo?.id ?? todoId;
        const a = ordered.indexOf(anchor);
        const b = ordered.indexOf(todoId);
        if (a !== -1 && b !== -1) {
          const start = Math.min(a, b);
          const end = Math.max(a, b);
          return { active: true, anchorId: anchor, selectedIds: new Set(ordered.slice(start, end + 1)) };
        }
      }
      const next = new Set(prev.selectedIds);
      if (next.has(todoId)) next.delete(todoId);
      else next.add(todoId);
      if (next.size === 0) {
        visualActiveRef.current = false;
        return { active: false, anchorId: null, selectedIds: new Set() };
      }
      visualActiveRef.current = true;
      return { active: true, anchorId: prev.anchorId ?? todoId, selectedIds: next };
    });
  }, []);

  const visualTodos = useMemo(() => {
    if (!visualMode.active || visualMode.selectedIds.size === 0) return [];
    const resolvedSet = new Set();
    for (const id of visualMode.selectedIds) {
      resolvedSet.add(id);
      resolvedSet.add(store.lookup('todo', id));
    }
    return todos.filter((t) => resolvedSet.has(t.id));
  }, [visualMode.active, visualMode.selectedIds, todos, store]);

  useEffect(() => {
    exitVisualMode();
  }, [tagFilter, filter, hideDone, exitVisualMode]);

  const dismissRankDeltas = useCallback(() => {
    clearTimeout(rankTimerRef.current);
    setRankDeltas({});
    setReorderReason('');
  }, []);

  const aiReorder = useCallback(async () => {
    const beforeIds = store.getState().todos.filter((t) => !t.done).map((t) => t.id);
    const msg = await actions.aiReorder();
    const afterIds = store.getState().todos.filter((t) => !t.done).map((t) => t.id);
    const deltas = {};
    afterIds.forEach((id, newIdx) => {
      const oldIdx = beforeIds.indexOf(id);
      deltas[id] = oldIdx === -1 ? 'NEW' : oldIdx - newIdx;
    });
    const hasChanges = Object.values(deltas).some((d) => d !== 0);
    if (hasChanges) {
      const reason = String(msg || '').replace(/\s*u to undo\.?$/i, '').trim();
      setRankDeltas(deltas);
      setReorderReason(reason && reason !== 'Reordered.' ? reason : '');
      clearTimeout(rankTimerRef.current);
      rankTimerRef.current = setTimeout(() => {
        setRankDeltas({});
        setReorderReason('');
      }, 10_000);
    } else {
      dismissRankDeltas();
    }
    return msg;
  }, [actions, store, dismissRankDeltas]);

  const undo = useCallback(async () => {
    dismissRankDeltas();
    return actions.undo();
  }, [actions, dismissRankDeltas]);

  const runAutoTag = useCallback(async () => {
    const allTodos = store.getState().todos;
    const allTags = unarchived(store.getState().tags);
    if (!allTags.length) return 'Create at least one tag first (press T).';
    const untagged = allTodos.filter((t) => !t.done && (!t.tags || t.tags.length === 0));
    if (!untagged.length) return 'No untagged open tasks.';
    const res = await ai.autoTag({
      todos: untagged.map(({ id, title, notes }) => ({ id, title, notes: notes ?? '' })),
      tags: allTags,
    });
    return actions.batchApplyTags(res?.assignments || []);
  }, [store, actions]);

  const archiveTag = useCallback(
    async (tag) => {
      const msg = await actions.archiveTag(tag);
      if (String(selectedTagId) === String(tag.id)) {
        setSelectedTagId('all');
      }
      return msg;
    },
    [actions, selectedTagId]
  );

  const exportVisibleMarkdown = useCallback(async () => {
    const visibleTodos = visibleTodosFromRows(stateRef.current.visibleRows || []);
    if (!visibleTodos.length) {
      say('Nothing to export');
      return;
    }
    const md = visibleTodos.map((t) => formatChecklist(t, t.subtasks || [])).join('\n');
    await window.api.writeClipboard(md);
    say(`Exported ${visibleTodos.length} ${visibleTodos.length === 1 ? 'task' : 'tasks'} as Markdown`);
  }, [say]);

  const toggleAlwaysOnTop = useCallback(async () => {
    const next = !stateRef.current.alwaysOnTop;
    try {
      const resolved = window.api.setAlwaysOnTop ? await window.api.setAlwaysOnTop(next) : next;
      setAlwaysOnTop(Boolean(resolved));
      if (!window.api.setAlwaysOnTop && window.api.saveUiState) {
        await window.api.saveUiState({ alwaysOnTop: Boolean(resolved) }).catch(() => {});
      }
      say(resolved ? 'Window pinned always-on-top' : 'Window unpinned');
    } catch (err) {
      showError(err);
    }
  }, [say, showError]);

  const openPrompt = useCallback((newMode, value = '', placeholder = '', target = null) => {
    setMode(newMode);
    setPromptState({ value, placeholder, target });
  }, []);

  const closePrompt = useCallback(() => {
    setMode('normal');
    setPromptState({ value: '', placeholder: '', target: null });
  }, []);

  const workspaces = configData.workspaces || [];
  const activeWorkspaceId = configData.activeWorkspaceId || workspaces[0]?.id || 'default';
  const activeWorkspace = getActiveWorkspace(configData);

  const syncConfig = useCallback((rawConfig) => {
    const normalized = normalizeConfig(rawConfig);
    setConfigData(normalized);
    return normalized;
  }, []);

  const applyWorkspaceUiState = useCallback((uiState, fallbackHideDone) => {
    setSelectedTagId(uiState?.selectedTagId ?? 'all');
    setCollapsedTodoIds(Array.isArray(uiState?.collapsedTodoIds) ? new Set(uiState.collapsedTodoIds) : new Set());
    setDoneSectionCollapsed(Boolean(uiState?.doneSectionCollapsed));
    if (typeof uiState?.hideDone === 'boolean') {
      setHideDone(uiState.hideDone);
    } else if (typeof fallbackHideDone === 'boolean') {
      setHideDone(fallbackHideDone);
    }
  }, []);

  const resetWorkspaceView = useCallback(async ({ reloadUiState = false, fallbackHideDone } = {}) => {
    store.reset();
    exitVisualMode();
    dismissRankDeltas();
    setFilter('');
    setInlineEdit(null);
    setStale(false);
    setAttachments({});
    setSelection({ key: null, index: 0 });
    if (reloadUiState) {
      const wsUiState = window.api.getUiState ? await window.api.getUiState().catch(() => ({})) : {};
      applyWorkspaceUiState(wsUiState, fallbackHideDone);
    }
  }, [store, exitVisualMode, dismissRankDeltas, applyWorkspaceUiState]);

  const applySavedConfig = useCallback(async (newConfig) => {
    const prevActive = getActiveWorkspace(stateRef.current.configData || configData);
    const res = await window.api.saveConfig(newConfig);
    if (!res?.ok) return res;

    const savedCfg = syncConfig(res.config || newConfig);
    const nextActive = getActiveWorkspace(savedCfg);
    const workspaceChanged = prevActive.id !== nextActive.id;
    if (workspaceChanged || prevActive.baseUrl !== nextActive.baseUrl) {
      if (workspaceChanged) uiStateLoadedRef.current = false;
      await resetWorkspaceView({
        reloadUiState: workspaceChanged,
        fallbackHideDone: savedCfg.hideDone,
      });
      if (workspaceChanged) uiStateLoadedRef.current = true;
    }

    setHideDone(newConfig.hideDone);
    setTheme(newConfig.theme);
    setDensity(newConfig.density);
    return { ...res, config: savedCfg };
  }, [configData, syncConfig, resetWorkspaceView]);

  const switchWorkspace = useCallback(async (targetWorkspaceId) => {
    const curCfg = stateRef.current.configData || configData;
    const target = (curCfg.workspaces || []).find((ws) => ws.id === targetWorkspaceId);
    if (!target) {
      say(`Workspace "${targetWorkspaceId}" not found.`, true);
      return false;
    }
    if (target.id === curCfg.activeWorkspaceId) {
      setWorkspaceModalOpen(false);
      say(`Workspace: ${target.name}`);
      return true;
    }

    setWorkspaceModalOpen(false);
    say(`Switching to "${target.name}"…`);
    // Prevent in-flight React effects from flushing old workspace UI state into the new bucket.
    uiStateLoadedRef.current = false;
    try {
      let res;
      if (window.api.switchWorkspace) {
        res = await window.api.switchWorkspace(target.id);
      } else {
        const nextCfg = withActiveWorkspace(curCfg, target.id);
        res = await window.api.saveConfig(nextCfg);
        res = { ...res, config: nextCfg, workspace: target };
      }

      if (!res?.ok) {
        uiStateLoadedRef.current = true;
        say(res?.error || 'Failed to switch workspace', true);
        return false;
      }

      const nextCfg = syncConfig(res.config || withActiveWorkspace(curCfg, target.id));
      await resetWorkspaceView({ reloadUiState: true, fallbackHideDone: nextCfg.hideDone });
      uiStateLoadedRef.current = true;

      await load();
      say(res.warning || `Workspace: ${target.name}`, Boolean(res.warning));
      return true;
    } catch (err) {
      uiStateLoadedRef.current = true;
      showError(err);
      return false;
    }
  }, [configData, syncConfig, resetWorkspaceView, load, say, showError]);

  const cycleWorkspace = useCallback((delta) => {
    const list = (stateRef.current.configData || configData).workspaces || [];
    if (list.length <= 1) {
      say('Only one workspace configured (press c to add more)');
      return;
    }
    const curId = (stateRef.current.configData || configData).activeWorkspaceId;
    const idx = Math.max(0, list.findIndex((ws) => ws.id === curId));
    const nextIdx = (idx + delta + list.length) % list.length;
    return switchWorkspace(list[nextIdx].id);
  }, [configData, switchWorkspace, say]);

  const selectWorkspaceBySlot = useCallback((num) => {
    const list = (stateRef.current.configData || configData).workspaces || [];
    const target = list[num - 1];
    if (!target) {
      say(`Workspace ${num} is not configured.`);
      return;
    }
    return switchWorkspace(target.id);
  }, [configData, switchWorkspace, say]);

  // Theme & Density live application
  useEffect(() => {
    applyThemeToDocument(theme, omarchyTheme);
  }, [theme, omarchyTheme]);

  useEffect(() => {
    applyDensityToDocument(density);
  }, [density]);

  // Initialization
  useEffect(() => {
    window.api.info().then((meta) => {
      setInfo(meta || {});
      if (meta?.connectionStatus) {
        setConnectionStatus(meta.connectionStatus);
      }
    });

    async function init() {
      try {
        const [configInfo, uiState, sysTheme] = await Promise.all([
          window.api.getConfig(),
          window.api.getUiState ? window.api.getUiState().catch(() => ({})) : Promise.resolve({}),
          window.api.getOmarchyTheme ? window.api.getOmarchyTheme().catch(() => null) : Promise.resolve(null),
        ]);
        if (sysTheme) setOmarchyTheme(sysTheme);

        const normalizedCfg = syncConfig(configInfo?.config);
        let initialTheme = normalizedCfg.theme || 'tokyo-night';
        let initialDensity = normalizedCfg.density || 'comfortable';

        if (uiState && typeof uiState === 'object') {
          if (uiState.selectedTagId !== undefined) setSelectedTagId(uiState.selectedTagId);
          if (Array.isArray(uiState.collapsedTodoIds)) {
            setCollapsedTodoIds(new Set(uiState.collapsedTodoIds));
          }
          if (typeof uiState.doneSectionCollapsed === 'boolean') {
            setDoneSectionCollapsed(uiState.doneSectionCollapsed);
          }
          if (uiState.doneSortOrder && ['recent', 'oldest', 'position', 'alpha'].includes(uiState.doneSortOrder)) {
            setDoneSortOrder(uiState.doneSortOrder);
          }
          if (uiState.theme) initialTheme = uiState.theme;
          if (uiState.density) initialDensity = uiState.density;
          if (typeof uiState.alwaysOnTop === 'boolean') setAlwaysOnTop(uiState.alwaysOnTop);
        }

        setTheme(initialTheme);
        setDensity(initialDensity);
        applyThemeToDocument(initialTheme, sysTheme);
        applyDensityToDocument(initialDensity);
        uiStateLoadedRef.current = true;

        if (!configInfo.exists) {
          openConfigModal({ isInitialSetup: true, configInfo });
        } else {
          setHideDone(normalizedCfg.hideDone);
          await load();
        }
      } catch (err) {
        uiStateLoadedRef.current = true;
        showError(err);
      }
    }

    init();
  }, [load, openConfigModal, showError, syncConfig]);

  useEffect(() => {
    if (!uiStateLoadedRef.current || !window.api.saveUiState) return;
    window.api
      .saveUiState({
        selectedTagId,
        collapsedTodoIds: Array.from(collapsedTodoIds),
        doneSectionCollapsed,
        doneSortOrder,
        hideDone,
        theme,
        density,
      })
      .catch(() => {});
  }, [selectedTagId, collapsedTodoIds, doneSectionCollapsed, doneSortOrder, hideDone, theme, density]);

  // Live updates: reload when the backend reports a change. While a prompt or
  // modal is open the reload waits, so the list never shifts under the user.
  // The store ignores reloads that land while a change is still being saved
  // and reloads itself once all changes are saved.
  const idle =
    mode === 'normal' &&
    !inlineEdit &&
    !descModal.open &&
    !tagModal.open &&
    !configModal.open &&
    !tagPickerOpen &&
    !workspaceModalOpen &&
    !pasteModal.open &&
    !paletteOpen &&
    !breakdownModal.open;

  useEffect(() => window.api.onDataChanged(() => setStale(true)), []);
  useEffect(() => window.api.onConnectionStatus?.(setConnectionStatus), []);
  useEffect(() => window.api.onThemeChanged?.((next) => setOmarchyTheme(next)), []);

  useEffect(() => {
    if (idle && stale) {
      setStale(false);
      load().catch(() => {});
    }
  }, [idle, stale, load]);

  const value = {
    ...actions,
    archiveTag,
    aiReorder,
    undo,
    runAutoTag,
    exportVisibleMarkdown,
    todos,
    tags,
    activeTags,
    selectedTagId: tagFilter,
    setSelectedTagId,
    selectTagBySlot,
    prefixActive,
    setPrefixActive,
    tagPickerOpen,
    setTagPickerOpen,
    openTagPicker,
    closeTagPicker,
    workspaceModalOpen,
    openWorkspaceModal,
    closeWorkspaceModal,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    configData,
    applySavedConfig,
    switchWorkspace,
    cycleWorkspace,
    selectWorkspaceBySlot,
    paletteOpen,
    openPalette,
    closePalette,
    tagModal,
    openTagModal,
    closeTagModal,
    pasteModal,
    openPasteModal,
    closePasteModal,
    descModal,
    openDescModal,
    closeDescModal,
    breakdownModal,
    openBreakdownModal,
    closeBreakdownModal,
    attachments,
    selected,
    setSelected: setSelectedIdx,
    navigateSelection,
    hideDone,
    setHideDone,
    doneSectionCollapsed,
    setDoneSectionCollapsed,
    doneSortOrder,
    setDoneSortOrder,
    matchingDoneTodos,
    inlineEdit,
    startInlineEdit,
    stopInlineEdit,
    visualMode,
    visualTodos,
    isVisualActive,
    enterVisualMode,
    exitVisualMode,
    extendVisualToRow,
    selectAllVisibleVisual,
    toggleVisualTodo,
    rankDeltas,
    reorderReason,
    dismissRankDeltas,
    theme,
    setTheme,
    omarchyTheme,
    density,
    setDensity,
    alwaysOnTop,
    toggleAlwaysOnTop,
    filter,
    setFilter,
    mode,
    promptState,
    status,
    say,
    helpOpen,
    setHelpOpen,
    mcpCommand: info.mcpCommand,
    appVersion: info.version,
    configModal,
    openConfigModal,
    closeConfigModal,
    visibleRows,
    current,
    resolveId: store.lookup,
    load,
    refreshData,
    run,
    collapsedTodoIds,
    toggleCollapse,
    toggleAllCollapse,
    attachFiles,
    attachDocument,
    removeAttachment,
    openAttachmentFile,
    openPrompt,
    closePrompt,
    showError,
    pendingDRef,
    pendingClearDoneRef,
    copyTodo,
    copySubtask,
    connectionStatus,
    stale,
    canUndo,
    pendingCount,
  };

  return <TodoContext.Provider value={value}>{children}</TodoContext.Provider>;
}
