import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import { ApiService } from '../services/api';
import { loadConfig, saveConfig as persistConfig, loadUiState, saveUiState } from '../services/storage';
import { formatChecklist } from '../utils/markdown';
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

// Unwraps a {data} / {error} reply
async function unwrap(reply) {
  const res = await reply;
  if (res.error) throw Object.assign(new Error(res.error), { status: res.status });
  return res.data;
}

const keyOf = (row) => (row ? { kind: row.kind, id: row.id } : null);
const sameKey = (a, b) => a?.kind === b?.kind && a?.id === b?.id;

export function TodoProvider({ children }) {
  const apiRef = useRef(new ApiService());
  const call = useCallback((method, url, body) => unwrap(apiRef.current.request(method, url, body)), []);
  const showErrorRef = useRef(null);
  const [store] = useState(() =>
    createOptimisticStore({
      fetchSnapshot: async () => {
        const [todos, tags] = await Promise.all([call('GET', '/todos'), call('GET', '/tags?include_archived=true').catch(() => [])]);
        return { todos, tags: tags || [] };
      },
      onError: (err) => showErrorRef.current(err),
    })
  );
  const { todos, tags } = useSyncExternalStore(store.subscribe, store.getState);
  const canUndo = useSyncExternalStore(store.subscribe, store.canUndo);
  const pendingCount = useSyncExternalStore(store.subscribe, store.pendingCount);

  const [selectedTagId, setSelectedTagId] = useState('all');
  // The selected row by identity, plus its last index to fall back on when it disappears.
  const [selection, setSelection] = useState({ key: null, index: 0 });
  const [hideDone, setHideDone] = useState(false);
  const [doneSectionCollapsed, setDoneSectionCollapsed] = useState(false);
  const [doneSortOrder, setDoneSortOrder] = useState('recent'); // recent | oldest | position | alpha
  const [collapsedTodoIds, setCollapsedTodoIds] = useState(() => new Set());
  const [filter, setFilter] = useState('');
  const [mode, setMode] = useState('normal'); // normal | add | edit | add-subtask | edit-subtask | filter
  const [promptState, setPromptState] = useState({ value: '', placeholder: '', target: null });
  const [status, setStatus] = useState({ text: '', kind: 'info', isError: false });
  const [connectionStatus, setConnectionStatus] = useState({ connected: false, reconnecting: false, error: '' });
  const [configState, setConfigState] = useState({ exists: false, config: null });

  // Modals & Sheets
  const [configModal, setConfigModal] = useState({ open: false, notice: '' });
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tagModal, setTagModal] = useState({ open: false, selectedTodoId: null });
  const [actionSheet, setActionSheet] = useState({ open: false, item: null });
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
    kind: 'todo',
    mode: 'view',
  });
  const [breakdownModal, setBreakdownModal] = useState({
    open: false,
    todo: null,
    steps: [],
    loading: false,
    error: '',
  });
  const [reorderMode, setReorderMode] = useState(false);
  const [inlineSearchOpen, setInlineSearchOpen] = useState(false);
  const [rankDeltas, setRankDeltas] = useState({});
  const [reorderReason, setReorderReason] = useState('');

  const pendingDRef = useRef(false);
  const rankTimerRef = useRef(null);
  const breakdownSeqRef = useRef(0);

  // The tag filter falls back to all tasks while its tag is gone, e.g. deleted
  // or archived, however that happened: here, by undo, or on another client.
  const selectedTag = selectedTagId === 'all' ? null : findTag(tags, store.lookup('tag', selectedTagId));
  const activeTag = selectedTag && !selectedTag.archived ? selectedTag : null;
  const tagFilter = activeTag ? activeTag.id : 'all';
  const activeTags = useMemo(() => unarchived(tags), [tags]);

  const visibleRows = useMemo(
    () =>
      filterAndFlattenRows(todos, {}, {
        hideDone,
        filter,
        selectedTagId: tagFilter,
        collapsedTodoIds,
        collapseDoneSection: !hideDone && doneSectionCollapsed,
        doneSortOrder,
      }),
    [todos, hideDone, filter, tagFilter, collapsedTodoIds, doneSectionCollapsed, doneSortOrder]
  );

  const matchingDoneTodos = useMemo(() => {
    if (hideDone) return [];
    if (!doneSectionCollapsed) {
      return visibleRows.filter((r) => r.kind === 'todo' && r.todo.done).map((r) => r.todo);
    }
    return filterAndFlattenRows(todos, {}, {
      hideDone: false,
      filter,
      selectedTagId: tagFilter,
      doneSortOrder,
    })
      .filter((r) => r.kind === 'todo' && r.todo.done)
      .map((r) => r.todo);
  }, [hideDone, doneSectionCollapsed, visibleRows, todos, filter, tagFilter, doneSortOrder]);

  // A row matches the selection by kind and id, following temporary ids to real ones.
  const indexOfSelection = useCallback((rows, { key, index }) => {
    const i = key
      ? rows.findIndex((r) => r.kind === key.kind && (r.id === key.id || r.id === store.lookup(key.kind, key.id)))
      : -1;
    return i >= 0 ? i : Math.max(0, Math.min(index, rows.length - 1));
  }, [store]);

  const selected = useMemo(() => indexOfSelection(visibleRows, selection), [indexOfSelection, visibleRows, selection]);
  const current = visibleRows[selected] || null;

  const stateRef = useRef({});
  useEffect(() => {
    stateRef.current = {
      activeTag,
      selected,
      collapsedTodoIds,
      visibleRows,
      configState,
      normalizedConfig,
    };
  });

  // Follow the row shown as selected, so the selection sticks to it when the
  // list changes. Skipped if the selection changed again since this render.
  useEffect(() => {
    const key = keyOf(current);
    if (selection.index === selected && sameKey(selection.key, key)) return;
    setSelection((prev) => (prev === selection ? { key, index: selected } : prev));
  }, [selection, current, selected]);

  const sayTimerRef = useRef(null);
  const say = useCallback((text, options = {}) => {
    if (sayTimerRef.current) {
      clearTimeout(sayTimerRef.current);
      sayTimerRef.current = null;
    }
    const opts = typeof options === 'boolean' ? { kind: options ? 'error' : 'info' } : options;
    const kind = text ? opts.kind || 'info' : 'info';
    setStatus({ text: text || '', kind, isError: kind === 'error' });
    if (text && kind !== 'progress') {
      const hasUndoHint = /u to undo\.?$/i.test(text);
      const durationMs = kind === 'error' ? 4500 : hasUndoHint ? 3800 : 2200;
      sayTimerRef.current = setTimeout(() => {
        setStatus({ text: '', kind: 'info', isError: false });
        sayTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (sayTimerRef.current) clearTimeout(sayTimerRef.current);
      if (rankTimerRef.current) clearTimeout(rankTimerRef.current);
    };
  }, []);

  // Takes an index or an updater of the current index, like a state setter.
  const setSelectedIdx = useCallback((updater) => {
    setSelection((prev) => {
      const rows = stateRef.current.visibleRows || [];
      const next = typeof updater === 'function' ? updater(indexOfSelection(rows, prev)) : updater;
      return { key: keyOf(rows[next]), index: next };
    });
  }, [indexOfSelection]);

  const selectItem = useCallback((kind, id) => {
    setSelection((prev) => ({ key: { kind, id }, index: indexOfSelection(stateRef.current.visibleRows || [], prev) }));
  }, [indexOfSelection]);

  const closeAllOverlays = useCallback(() => {
    setMode('normal');
    setHelpOpen(false);
    setWorkspaceModalOpen(false);
    setActionSheet({ open: false, item: null });
    setPasteModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setTagModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setDescModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setBreakdownModal((prev) => (prev.open ? { ...prev, open: false, todo: null, steps: [], loading: false, error: '' } : prev));
  }, []);

  const openWorkspaceModal = useCallback(() => {
    closeAllOverlays();
    setWorkspaceModalOpen(true);
  }, [closeAllOverlays]);

  const closeWorkspaceModal = useCallback(() => {
    setWorkspaceModalOpen(false);
  }, []);

  const openConfigModal = useCallback((notice = '') => {
    closeAllOverlays();
    setConfigModal({ open: true, notice });
  }, [closeAllOverlays]);

  const closeConfigModal = useCallback(() => {
    setConfigModal({ open: false, notice: '' });
  }, []);

  const openActionSheet = useCallback((item) => {
    closeAllOverlays();
    setActionSheet({ open: true, item });
  }, [closeAllOverlays]);

  const closeActionSheet = useCallback(() => {
    setActionSheet({ open: false, item: null });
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
    apiRef.current
      .breakdown({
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

  const openPasteModal = useCallback(
    ({ items, targetKind = 'todo', targetTodo = null, position = null }) => {
      closeAllOverlays();
      setPasteModal({ open: true, items, targetKind, targetTodo, position });
    },
    [closeAllOverlays]
  );

  const closePasteModal = useCallback(() => {
    setPasteModal({ open: false, items: [], targetKind: 'todo', targetTodo: null, position: null });
  }, []);

  const openTagModal = useCallback((selectedTodoId = null) => {
    closeAllOverlays();
    setTagModal({ open: true, selectedTodoId });
  }, [closeAllOverlays]);

  const closeTagModal = useCallback(() => {
    setTagModal({ open: false, selectedTodoId: null });
  }, []);

  const showError = useCallback((err) => {
    if (err.status === 401) {
      openConfigModal(`${err.message} Enter a valid access token.`);
    } else {
      say(err.message, true);
    }
  }, [openConfigModal, say]);

  showErrorRef.current = showError;

  const load = useCallback(async () => {
    try {
      await store.load();
    } catch (err) {
      showError(err);
    }
  }, [store, showError]);

  // Changes are saved and reloaded by the store, so run only reports the outcome.
  const run = useCallback(async (label, action) => {
    if (label) say(label, { kind: 'progress' });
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
    ai: {
      prioritize: (open) => apiRef.current.prioritize(open),
      fixGrammar: (todo) => apiRef.current.fixGrammar(todo),
      breakdown: (todo) => apiRef.current.breakdown(todo),
      autoTag: (payload) => apiRef.current.autoTag(payload),
    },
    ui: {
      select: selectItem,
      uncollapse: uncollapseTodo,
      rows: () => stateRef.current.visibleRows || [],
      activeTag: () => stateRef.current.activeTag,
    },
  }), [store, call, selectItem, uncollapseTodo]);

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
    if (!allTags.length) return 'Create at least one tag first (tap tags).';
    const untagged = allTodos.filter((t) => !t.done && (!t.tags || t.tags.length === 0));
    if (!untagged.length) return 'No untagged open tasks.';
    const res = await apiRef.current.autoTag({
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

  // Collapse / Expand
  const toggleCollapse = useCallback((todoId) => {
    const cur = stateRef.current;
    const curItem = cur.visibleRows[cur.selected];
    const targetId = todoId ?? curItem?.todo?.id;
    if (targetId === undefined || targetId === null) return;

    setCollapsedTodoIds((prev) => {
      const next = new Set(prev);
      if (next.has(targetId)) next.delete(targetId);
      else next.add(targetId);
      return next;
    });
  }, []);

  const toggleAllCollapse = useCallback(() => {
    const cur = stateRef.current;
    const todosWithSubtasks = store.getState().todos.filter((t) => t.subtasks && t.subtasks.length > 0);
    if (todosWithSubtasks.length === 0) return;

    const anyExpanded = todosWithSubtasks.some((t) => !cur.collapsedTodoIds.has(t.id));
    setCollapsedTodoIds(new Set(anyExpanded ? todosWithSubtasks.map((t) => t.id) : []));
  }, [store]);

  // Clipboard
  const copyTodo = useCallback(async (todo, withSubtasks = false, { silent = false } = {}) => {
    if (!todo) return false;
    const subtasks = withSubtasks ? todo.subtasks || [] : [];
    const ok = await apiRef.current.writeClipboard(formatChecklist(todo, subtasks));
    if (!ok) {
      say('Clipboard unavailable', { kind: 'error' });
      return false;
    }
    if (!silent) {
      const n = subtasks.length;
      say(n ? `Copied todo with ${n} subtask${n > 1 ? 's' : ''}` : 'Copied todo', { kind: 'success' });
    }
    return true;
  }, [say]);

  const copySubtask = useCallback(async (subtask, { silent = false } = {}) => {
    if (!subtask) return false;
    const ok = await apiRef.current.writeClipboard(formatChecklist(subtask));
    if (!ok) {
      say('Clipboard unavailable', { kind: 'error' });
      return false;
    }
    if (!silent) {
      say('Copied subtask', { kind: 'success' });
    }
    return true;
  }, [say]);

  const copyNotes = useCallback(async (itemOrNotes, { silent = false } = {}) => {
    const notes = typeof itemOrNotes === 'string' ? itemOrNotes : itemOrNotes?.notes;
    if (!notes || !notes.trim()) return false;
    const ok = await apiRef.current.writeClipboard(notes);
    if (!ok) {
      say('Clipboard unavailable', { kind: 'error' });
      return false;
    }
    if (!silent) {
      say('Copied notes', { kind: 'success' });
    }
    return true;
  }, [say]);

  // Prompt Controls
  const openPrompt = useCallback((newMode, value = '', placeholder = '', target = null) => {
    setMode(newMode);
    setPromptState({ value, placeholder, target });
  }, []);

  const closePrompt = useCallback(() => {
    setMode('normal');
    setPromptState({ value: '', placeholder: '', target: null });
  }, []);

  const normalizedConfig = useMemo(() => normalizeConfig(configState?.config), [configState?.config]);
  const workspaces = normalizedConfig.workspaces || [];
  const activeWorkspaceId = normalizedConfig.activeWorkspaceId || workspaces[0]?.id || 'default';
  const activeWorkspace = getActiveWorkspace(normalizedConfig);

  const initialLoadedRef = useRef(false);

  const resetWorkspaceView = useCallback(async ({ reloadUiState = false, workspaceId } = {}) => {
    initialLoadedRef.current = false;
    store.reset();
    dismissRankDeltas();
    setFilter('');
    setInlineSearchOpen(false);
    setReorderMode(false);
    setSelection({ key: null, index: 0 });
    if (reloadUiState && workspaceId) {
      const uiState = await loadUiState(workspaceId);
      setHideDone(Boolean(uiState.hideDone));
      setDoneSectionCollapsed(Boolean(uiState.doneSectionCollapsed));
      setSelectedTagId(uiState.selectedTagId || 'all');
      setCollapsedTodoIds(new Set(uiState.collapsedTodoIds || []));
    }
    initialLoadedRef.current = true;
  }, [store, dismissRankDeltas]);

  // Configuration management
  const applyNewConfig = useCallback(async (newConfig) => {
    const prevCfg = stateRef.current.normalizedConfig || normalizedConfig;
    const prevWsId = prevCfg.activeWorkspaceId;
    const prevBaseUrl = prevCfg.baseUrl;
    const saved = await persistConfig(newConfig);
    const activeWs = getActiveWorkspace(saved);
    apiRef.current.updateConfig(saved);
    setConfigState({ exists: true, config: saved });

    if (prevWsId !== activeWs.id || prevBaseUrl !== activeWs.baseUrl) {
      await resetWorkspaceView({
        reloadUiState: prevWsId !== activeWs.id,
        workspaceId: activeWs.id,
      });
    }

    apiRef.current.startEvents(load, setConnectionStatus);
    await load();
  }, [normalizedConfig, resetWorkspaceView, load]);

  const switchWorkspace = useCallback(async (targetWorkspaceId) => {
    const curCfg = stateRef.current.normalizedConfig || normalizedConfig;
    const target = curCfg.workspaces.find((ws) => ws.id === targetWorkspaceId);
    if (!target) {
      say(`Workspace "${targetWorkspaceId}" not found.`, { kind: 'error' });
      return false;
    }
    setWorkspaceModalOpen(false);
    if (target.id === curCfg.activeWorkspaceId) {
      say(`Workspace: ${target.name}`);
      return true;
    }

    say(`Switching to "${target.name}"…`, { kind: 'progress' });
    initialLoadedRef.current = false;
    try {
      const nextCfg = withActiveWorkspace(curCfg, target.id);
      const saved = await persistConfig(nextCfg);
      apiRef.current.updateConfig(saved);
      setConfigState({ exists: true, config: saved });

      await resetWorkspaceView({ reloadUiState: true, workspaceId: target.id });

      apiRef.current.startEvents(load, setConnectionStatus);
      await load();
      say(`Workspace: ${target.name}`, { kind: 'success' });
      return true;
    } catch (err) {
      initialLoadedRef.current = true;
      showError(err);
      return false;
    }
  }, [normalizedConfig, resetWorkspaceView, load, say, showError]);

  const cycleWorkspace = useCallback((delta) => {
    const curCfg = stateRef.current.normalizedConfig || normalizedConfig;
    const list = curCfg.workspaces || [];
    if (list.length <= 1) {
      say('Only one workspace configured (press c to add more)');
      return;
    }
    const idx = Math.max(0, list.findIndex((ws) => ws.id === curCfg.activeWorkspaceId));
    const nextIdx = (idx + delta + list.length) % list.length;
    return switchWorkspace(list[nextIdx].id);
  }, [normalizedConfig, switchWorkspace, say]);

  const selectWorkspaceBySlot = useCallback((num) => {
    const list = (stateRef.current.normalizedConfig || normalizedConfig).workspaces || [];
    const target = list[num - 1];
    if (!target) {
      say(`Workspace ${num} is not configured.`);
      return;
    }
    return switchWorkspace(target.id);
  }, [normalizedConfig, switchWorkspace, say]);

  // Initial load
  useEffect(() => {
    (async () => {
      const { exists, config } = await loadConfig();
      const ws = getActiveWorkspace(config);
      const uiState = await loadUiState(ws.id);
      setHideDone(uiState.hideDone || false);
      setDoneSectionCollapsed(Boolean(uiState.doneSectionCollapsed));
      if (uiState.doneSortOrder && ['recent', 'oldest', 'position', 'alpha'].includes(uiState.doneSortOrder)) {
        setDoneSortOrder(uiState.doneSortOrder);
      }
      setSelectedTagId(uiState.selectedTagId || 'all');
      setCollapsedTodoIds(new Set(uiState.collapsedTodoIds || []));
      initialLoadedRef.current = true;

      setConfigState({ exists, config });
      apiRef.current.updateConfig(config);

      if (!exists || !ws.baseUrl) {
        openConfigModal('Welcome! Please configure your remote server URL to get started.');
      } else {
        apiRef.current.startEvents(load, setConnectionStatus);
        await load();
      }
    })();

    return () => {
      apiRef.current.stopEvents();
    };
  }, [load, openConfigModal]);

  // Save UI state changes
  useEffect(() => {
    if (!initialLoadedRef.current) return;
    saveUiState({
      hideDone,
      doneSectionCollapsed,
      doneSortOrder,
      selectedTagId,
      collapsedTodoIds: Array.from(collapsedTodoIds),
    }, activeWorkspaceId);
  }, [hideDone, doneSectionCollapsed, doneSortOrder, selectedTagId, collapsedTodoIds, activeWorkspaceId]);

  const value = {
    ...actions,
    archiveTag,
    aiReorder,
    undo,
    runAutoTag,
    rankDeltas,
    reorderReason,
    dismissRankDeltas,
    todos,
    tags,
    activeTags,
    selectedTagId: tagFilter,
    setSelectedTagId,
    selected,
    setSelected: setSelectedIdx,
    current,
    visibleRows,
    resolveId: store.lookup,
    hideDone,
    setHideDone,
    doneSectionCollapsed,
    setDoneSectionCollapsed,
    doneSortOrder,
    setDoneSortOrder,
    matchingDoneTodos,
    collapsedTodoIds,
    reorderMode,
    setReorderMode,
    inlineSearchOpen,
    setInlineSearchOpen,
    toggleCollapse,
    toggleAllCollapse,
    filter,
    setFilter,
    mode,
    setMode,
    promptState,
    openPrompt,
    closePrompt,
    status,
    say,
    connectionStatus,
    configState,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    workspaceModalOpen,
    openWorkspaceModal,
    closeWorkspaceModal,
    switchWorkspace,
    cycleWorkspace,
    selectWorkspaceBySlot,
    configModal,
    openConfigModal,
    closeConfigModal,
    closeAllOverlays,
    helpOpen,
    setHelpOpen,
    actionSheet,
    openActionSheet,
    closeActionSheet,
    descModal,
    openDescModal,
    closeDescModal,
    breakdownModal,
    openBreakdownModal,
    closeBreakdownModal,
    tagModal,
    openTagModal,
    closeTagModal,
    pasteModal,
    openPasteModal,
    closePasteModal,
    run,
    load,
    refreshData,
    copyTodo,
    copySubtask,
    copyNotes,
    applyNewConfig,
    testConnection: (params) => apiRef.current.testConnection(params),
    pendingDRef,
    canUndo,
    pendingCount,
  };

  return <TodoContext.Provider value={value}>{children}</TodoContext.Provider>;
}
