import React, { useRef, useLayoutEffect, useState, useEffect } from 'react';
import { useTodo } from '../context/TodoContext';
import { TodoItem } from './TodoItem';
import { SubtaskItem } from './SubtaskItem';
import { AttachmentItem } from './AttachmentItem';

function renderRow(item, i, selected) {
  const isSelected = i === selected;
  if (item.kind === 'todo') {
    return (
      <TodoItem
        key={`todo-${item.id}`}
        todo={item.todo}
        index={i}
        isSelected={isSelected}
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
  if (item.kind === 'attachment') {
    return (
      <AttachmentItem
        key={`att-${item.todo.id}-${item.id}`}
        attachment={item.attachment}
        index={i}
        isSelected={isSelected}
      />
    );
  }
  return null;
}

const SORT_MODES = [
  { id: 'recent', label: 'Newest', desc: 'Most recently completed first' },
  { id: 'oldest', label: 'Oldest', desc: 'Earliest completed first' },
  { id: 'position', label: 'Original', desc: 'List position order' },
  { id: 'alpha', label: 'A–Z', desc: 'Alphabetical by title' },
];

export function TodoList() {
  const {
    visibleRows,
    selected,
    hideDone,
    doneSectionCollapsed,
    setDoneSectionCollapsed,
    doneSortOrder,
    setDoneSortOrder,
    matchingDoneTodos,
    clearCompleted,
    reorderReason,
    dismissRankDeltas,
    run,
  } = useTodo();
  const listRef = useRef(null);
  const sortMenuRef = useRef(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutsideClick = (e) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
        e.stopPropagation();
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (matchingDoneTodos.length === 0) setConfirmClear(false);
  }, [matchingDoneTodos.length]);

  useLayoutEffect(() => {
    listRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }, [selected, visibleRows]);

  const splitIdx = visibleRows.findIndex((r) => r.todo.done);
  const openRows = splitIdx === -1 ? visibleRows : visibleRows.slice(0, splitIdx);
  const doneRows = splitIdx === -1 ? [] : visibleRows.slice(splitIdx);
  const showCompletedDivider = !hideDone && matchingDoneTodos.length > 0;
  const hasListContent = visibleRows.length > 0 || showCompletedDivider;

  return (
    <>
      <div
        id="list"
        ref={listRef}
        className={hasListContent ? 'm-0 px-2 py-2 flex-1 overflow-y-auto' : 'hidden'}
      >
        {reorderReason && (
          <div
            id="ai-reorder-banner"
            className="mb-2 px-3 py-1.5 rounded border border-accent/40 bg-accent/10 text-xs font-mono text-fg flex items-center justify-between gap-2"
          >
            <div className="min-w-0 truncate">
              <span className="text-accent font-semibold mr-1.5">AI Priority:</span>
              <span>{reorderReason}</span>
            </div>
            <button
              type="button"
              onClick={dismissRankDeltas}
              aria-label="Dismiss AI rationale"
              className="text-muted hover:text-fg px-1 cursor-pointer shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {openRows.length > 0 && (
          <ul className="list-none m-0 p-0 space-y-1">
            {openRows.map((item, idx) => renderRow(item, idx, selected))}
          </ul>
        )}

        {showCompletedDivider && (
          <div
            role="separator"
            aria-label={`Completed tasks (${matchingDoneTodos.length})`}
            className="completed-divider my-2.5 px-2 py-1 flex items-center gap-2 font-mono text-[11px] text-muted select-none"
          >
            <span className="h-px flex-1 bg-selected/60" />
            <button
              type="button"
              id="btn-toggle-completed"
              onClick={() => setDoneSectionCollapsed((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface/60 border border-selected/60 hover:border-accent/50 hover:text-fg text-muted transition-colors cursor-pointer"
              title={doneSectionCollapsed ? 'Expand completed tasks' : 'Collapse completed tasks'}
            >
              <span className="text-[10px] text-accent">{doneSectionCollapsed ? '▸' : '▾'}</span>
              <span>Completed ({matchingDoneTodos.length})</span>
            </button>

            <div className="relative inline-flex items-center" ref={sortMenuRef}>
              <button
                type="button"
                id="btn-sort-completed"
                onClick={() => setSortMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface/60 border border-selected/60 hover:border-accent/50 hover:text-fg text-muted transition-colors cursor-pointer"
                title={`Sort completed tasks (currently: ${SORT_MODES.find((m) => m.id === doneSortOrder)?.label || 'Newest'})`}
                aria-haspopup="menu"
                aria-expanded={sortMenuOpen}
              >
                <svg
                  className="w-3 h-3 text-accent"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m7 15 5 5 5-5" />
                  <path d="m7 9 5-5 5 5" />
                </svg>
                <span>{SORT_MODES.find((m) => m.id === doneSortOrder)?.label || 'Newest'}</span>
              </button>

              {sortMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1.5 z-40 min-w-44 py-1 rounded-lg border border-selected/80 bg-[#1a1b26]/95 backdrop-blur-md shadow-xl text-left"
                >
                  <div className="px-2.5 py-1 text-[10px] text-muted/80 font-medium border-b border-selected/40 mb-0.5">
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
                      className={`w-full px-2.5 py-1 text-left flex items-center justify-between text-[11px] hover:bg-selected/50 transition-colors cursor-pointer ${
                        doneSortOrder === mode.id ? 'text-accent font-medium' : 'text-fg/80'
                      }`}
                    >
                      <div className="flex flex-col">
                        <span>{mode.label}</span>
                        <span className="text-[9px] text-muted">{mode.desc}</span>
                      </div>
                      {doneSortOrder === mode.id && <span className="text-accent text-xs">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {confirmClear ? (
              <div className="inline-flex items-center gap-1">
                <span className="text-error text-[10px]">Clear {matchingDoneTodos.length}?</span>
                <button
                  type="button"
                  id="btn-confirm-clear-completed"
                  onClick={() => {
                    setConfirmClear(false);
                    run(null, () => clearCompleted(matchingDoneTodos));
                  }}
                  className="px-1.5 py-0.5 rounded bg-error/25 hover:bg-error/40 text-error font-semibold cursor-pointer"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-1.5 py-0.5 rounded bg-selected text-muted hover:text-fg cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                id="btn-clear-completed"
                onClick={() => setConfirmClear(true)}
                className="px-2 py-0.5 rounded border border-selected/50 hover:border-error/50 hover:text-error text-muted/80 transition-colors cursor-pointer"
                title="Clear completed tasks (D)"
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
      <div
        id="empty"
        hidden={hasListContent}
        className="flex-1 flex flex-col items-center justify-center p-8 select-none"
      >
        <div className="border border-selected/70 bg-surface/60 backdrop-blur-xs rounded-lg p-6 max-w-sm w-full font-mono text-xs text-muted shadow-lg">
          <div className="text-accent text-sm font-semibold mb-1 flex items-center justify-center gap-2">
            <span>✓</span> All tasks clear
          </div>
          <p className="mb-4 text-center text-fg/80">Nothing to do right now.</p>
          <div className="space-y-2 border-t border-selected/60 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-fg/90">New todo</span>
              <kbd className="px-1.5 py-0.5 rounded bg-selected border border-selected text-accent font-semibold text-[11px]">a</kbd>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-fg/90">Keyboard shortcuts</span>
              <kbd className="px-1.5 py-0.5 rounded bg-selected border border-selected text-accent font-semibold text-[11px]">?</kbd>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-fg/90">Backend config</span>
              <kbd className="px-1.5 py-0.5 rounded bg-selected border border-selected text-accent font-semibold text-[11px]">c</kbd>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
