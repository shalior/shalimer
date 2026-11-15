import React, { useRef, useLayoutEffect, useState, useEffect, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { TodoItem } from './TodoItem';
import { SubtaskItem } from './SubtaskItem';
import { CheckCircle2, Plus, HelpCircle, ArrowDown, RefreshCw, X, ArrowUpDown, Check } from 'lucide-react';
import * as todoState from '../context/todoState';

const SORT_MODES = [
  { id: 'recent', label: 'Newest', desc: 'Most recently completed first' },
  { id: 'oldest', label: 'Oldest', desc: 'Earliest completed first' },
  { id: 'position', label: 'Original', desc: 'List position order' },
  { id: 'alpha', label: 'A–Z', desc: 'Alphabetical by title' },
];

function renderRow(item, i, selected, dragProps) {
  const isSelected = i === selected;
  if (item.kind === 'todo') {
    const isDragging = dragProps?.dragState?.draggingId === item.todo.id;
    const isOver = dragProps?.dragState?.overId === item.todo.id && !isDragging;
    return (
      <TodoItem
        key={`todo-${item.id}`}
        todo={item.todo}
        index={i}
        isSelected={isSelected}
        isDragging={isDragging}
        isDragTarget={isOver}
        dragDy={isDragging ? dragProps.dragState.dy : 0}
        onStartDrag={dragProps?.onStartDrag}
      />
    );
  }
  if (item.kind === 'subtask') {
    return (
      <SubtaskItem
        key={`sub-${item.todo.id}-${item.id}`}
        subtask={item.subtask}
        isLast={item.isLast}
        index={i}
        isSelected={isSelected}
      />
    );
  }
  return null;
}

export function TodoList() {
  const {
    visibleRows,
    selected,
    openPrompt,
    setHelpOpen,
    hideDone,
    doneSectionCollapsed,
    setDoneSectionCollapsed,
    doneSortOrder,
    setDoneSortOrder,
    matchingDoneTodos,
    clearCompleted,
    reorderMode,
    setReorderMode,
    reorderTodos,
    todos,
    refreshData,
    reorderReason,
    dismissRankDeltas,
    run,
  } = useTodo();
  const listRef = useRef(null);
  const sortMenuRef = useRef(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target)) {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [sortMenuOpen]);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [dragState, setDragState] = useState(null);
  const touchStartRef = useRef(null);
  const cleanupDragRef = useRef(null);

  useEffect(() => {
    if (matchingDoneTodos.length === 0) setConfirmClear(false);
  }, [matchingDoneTodos.length]);

  useEffect(() => {
    return () => cleanupDragRef.current?.();
  }, []);

  useLayoutEffect(() => {
    if (dragState) return;
    listRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }, [selected, visibleRows, dragState]);

  const handleStartDrag = useCallback(
    (e, todoId) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      cleanupDragRef.current?.();

      const container = listRef.current;
      if (!container) return;

      const rowEls = Array.from(container.querySelectorAll('[data-reorder-todo-id]'));
      const metrics = rowEls
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            id: Number(el.getAttribute('data-reorder-todo-id')),
            midY: rect.top + rect.height / 2,
          };
        })
        .filter((m) => !Number.isNaN(m.id));
      if (metrics.length < 2) return;

      const startY = e.clientY;
      let latestOverId = todoId;
      setDragState({ draggingId: todoId, overId: todoId, dy: 0 });

      const onPointerMove = (ev) => {
        const dy = ev.clientY - startY;
        let closestId = todoId;
        let minDist = Infinity;
        for (const m of metrics) {
          const dist = Math.abs(ev.clientY - m.midY);
          if (dist < minDist) {
            minDist = dist;
            closestId = m.id;
          }
        }
        latestOverId = closestId;
        setDragState({ draggingId: todoId, overId: closestId, dy });
      };

      const finishDrag = () => {
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', finishDrag);
        document.removeEventListener('pointercancel', cancelDrag);
        cleanupDragRef.current = null;
        setDragState(null);

        if (latestOverId !== todoId) {
          const openIds = todos.filter((t) => !t.done).map((t) => t.id);
          const nextIds = todoState.reorderList(openIds, todoId, latestOverId);
          if (nextIds !== openIds) {
            run(null, () => reorderTodos(nextIds));
          }
        }
      };

      const cancelDrag = () => {
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', finishDrag);
        document.removeEventListener('pointercancel', cancelDrag);
        cleanupDragRef.current = null;
        setDragState(null);
      };

      cleanupDragRef.current = cancelDrag;
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', finishDrag);
      document.addEventListener('pointercancel', cancelDrag);
    },
    [todos, reorderTodos, run]
  );

  const handleTouchStart = (e) => {
    if (reorderMode || pullRefreshing || e.touches.length !== 1) return;
    if ((listRef.current?.scrollTop || 0) <= 0) {
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  };

  const handleTouchMove = (e) => {
    const start = touchStartRef.current;
    if (!start || reorderMode || pullRefreshing || e.touches.length !== 1) return;
    if ((listRef.current?.scrollTop || 0) > 0) {
      touchStartRef.current = null;
      if (pullDistance > 0) setPullDistance(0);
      return;
    }
    const dx = Math.abs(e.touches[0].clientX - start.x);
    const dy = e.touches[0].clientY - start.y;
    if (dy <= 0 || dx > dy * 0.9) {
      if (dx > 12) touchStartRef.current = null;
      if (pullDistance > 0) setPullDistance(0);
      return;
    }
    if (dy > 10) {
      setPullDistance(Math.min(84, (dy - 10) * 0.55));
    }
  };

  const handleTouchEnd = async () => {
    touchStartRef.current = null;
    if (pullDistance >= 56 && !pullRefreshing) {
      setPullRefreshing(true);
      setPullDistance(48);
      try {
        await refreshData();
      } finally {
        setPullRefreshing(false);
        setPullDistance(0);
      }
    } else if (pullDistance > 0) {
      setPullDistance(0);
    }
  };

  const splitIdx = visibleRows.findIndex((r) => r.todo.done);
  const openRows = splitIdx === -1 ? visibleRows : visibleRows.slice(0, splitIdx);
  const doneRows = splitIdx === -1 ? [] : visibleRows.slice(splitIdx);
  const showCompletedDivider = !hideDone && matchingDoneTodos.length > 0;
  const hasListContent = visibleRows.length > 0 || showCompletedDivider;

  if (!hasListContent) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none overflow-y-auto">
        <div className="border border-selected/70 bg-surface/80 backdrop-blur-md rounded-2xl p-6 max-w-xs w-full shadow-xl">
          <div className="w-12 h-12 rounded-full bg-accent/15 text-accent flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-fg mb-1">All Tasks Clear</h2>
          <p className="text-xs text-muted mb-5 font-mono">
            Nothing to do right now. Enjoy your day or add a new task.
          </p>

          <button
            type="button"
            onClick={() => openPrompt('add', '', 'New todo')}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-accent text-[#1a1b26] font-semibold text-sm active:scale-95 transition-all shadow-md cursor-pointer mb-3"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Task</span>
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-selected/40 text-muted hover:text-fg text-xs font-mono active:scale-95 transition-all cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>View Keybindings</span>
          </button>
        </div>
      </div>
    );
  }

  const dragProps = reorderMode ? { dragState, onStartDrag: handleStartDrag } : null;

  return (
    <div
      id="list"
      ref={listRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="m-0 px-3 py-2 flex-1 overflow-y-auto overscroll-contain"
    >
      {(pullDistance > 8 || pullRefreshing) && (
        <div
          className="flex items-center justify-center gap-2 text-xs font-mono text-accent py-1.5 transition-all"
          style={{ height: `${Math.max(32, Math.round(pullDistance))}px` }}
        >
          {pullRefreshing ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>Refreshing…</span>
            </>
          ) : pullDistance >= 56 ? (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Release to refresh</span>
            </>
          ) : (
            <>
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Pull to refresh</span>
            </>
          )}
        </div>
      )}

      {reorderReason && (
        <div className="mb-2 px-3 py-2 rounded-xl border border-accent/40 bg-accent/10 text-xs font-mono text-fg flex items-center justify-between gap-2">
          <div className="min-w-0 truncate">
            <span className="text-accent font-semibold mr-1.5">AI:</span>
            <span>{reorderReason}</span>
          </div>
          <button
            type="button"
            onClick={dismissRankDeltas}
            aria-label="Dismiss AI summary"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-muted hover:text-fg shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {reorderMode && (
        <div className="mb-2 px-3 py-2 rounded-xl border border-accent/50 bg-accent/10 text-xs font-mono flex items-center justify-between gap-2">
          <span className="text-accent font-medium">Drag handles to reorder open tasks</span>
          <button
            type="button"
            onClick={() => setReorderMode(false)}
            className="min-h-8 px-3 rounded-lg bg-accent text-[#1a1b26] font-bold text-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      )}

      {openRows.length > 0 && (
        <ul className="list-none m-0 p-0 space-y-1">
          {openRows.map((item, idx) => renderRow(item, idx, selected, dragProps))}
        </ul>
      )}

      {showCompletedDivider && (
        <div
          role="separator"
          aria-label={`Completed tasks (${matchingDoneTodos.length})`}
          className="my-3 px-1 py-1 flex items-center gap-2 font-mono text-xs text-muted select-none"
        >
          <span className="h-px flex-1 bg-selected/60" />
          <button
            type="button"
            onClick={() => setDoneSectionCollapsed((prev) => !prev)}
            className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1 rounded-lg bg-surface/80 border border-selected/60 hover:border-accent/50 text-muted hover:text-fg cursor-pointer"
          >
            <span className="text-accent">{doneSectionCollapsed ? '▸' : '▾'}</span>
            <span>Completed ({matchingDoneTodos.length})</span>
          </button>

          <div className="relative inline-flex items-center" ref={sortMenuRef}>
            <button
              type="button"
              id="btn-sort-completed-mobile"
              onClick={() => setSortMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-9 px-2.5 py-1 rounded-lg bg-surface/80 border border-selected/60 hover:border-accent/50 text-muted hover:text-fg cursor-pointer text-xs font-mono"
              aria-haspopup="menu"
              aria-expanded={sortMenuOpen}
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-accent" />
              <span>{SORT_MODES.find((m) => m.id === doneSortOrder)?.label || 'Newest'}</span>
            </button>

            {sortMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-1.5 z-40 min-w-44 py-1 rounded-xl border border-selected/80 bg-[#1a1b26]/95 backdrop-blur-md shadow-2xl text-left"
              >
                <div className="px-3 py-1.5 text-[11px] text-muted/80 font-medium border-b border-selected/40 mb-1">
                  Sort completed tasks
                </div>
                {SORT_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDoneSortOrder(mode.id);
                      setSortMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between text-xs hover:bg-selected/50 transition-colors cursor-pointer ${
                      doneSortOrder === mode.id ? 'text-accent font-medium' : 'text-fg/80'
                    }`}
                  >
                    <div className="flex flex-col">
                      <span>{mode.label}</span>
                      <span className="text-[10px] text-muted">{mode.desc}</span>
                    </div>
                    {doneSortOrder === mode.id && <Check className="w-3.5 h-3.5 text-accent" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {confirmClear ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  run(null, () => clearCompleted(matchingDoneTodos));
                }}
                className="min-h-9 px-3 py-1 rounded-lg bg-error/25 text-error font-semibold cursor-pointer"
              >
                Clear {matchingDoneTodos.length}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-9 px-2.5 py-1 rounded-lg bg-selected text-muted cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-9 px-2.5 py-1 rounded-lg border border-selected/50 hover:border-error/50 text-muted/80 hover:text-error cursor-pointer"
            >
              Clear
            </button>
          )}
          <span className="h-px flex-1 bg-selected/60" />
        </div>
      )}

      {doneRows.length > 0 && (
        <ul className="list-none m-0 p-0 space-y-1">
          {doneRows.map((item, idx) => renderRow(item, splitIdx + idx, selected))}
        </ul>
      )}
    </div>
  );
}
