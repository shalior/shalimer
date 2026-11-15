import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';
import { formatRelativeTime } from '../utils/markdown';
import {
  X,
  Check,
  Plus,
  Trash2,
  Edit2,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Tag,
  FileText,
  CornerDownRight,
  Copy,
  ListTree,
  GitBranch,
} from 'lucide-react';

export function ItemActionSheet() {
  const {
    actionSheet,
    closeActionSheet,
    todos,
    resolveId,
    run,
    toggle,
    edit,
    remove,
    move,
    addSubtask,
    toggleSubtask,
    removeSubtask,
    editSubtask,
    moveSubtask,
    openDescModal,
    openTagModal,
    openBreakdownModal,
    aiFix,
    aiFixSubtask,
    copyTodo,
    copySubtask,
  } = useTodo();

  const isOpen = actionSheet.open && actionSheet.item;
  const item = actionSheet.item;
  const isTodo = item?.kind === 'todo';

  const liveTarget = useMemo(() => {
    if (!isOpen || !item) return null;
    if (item.kind === 'todo') {
      const id = resolveId('todo', item.todo.id);
      return todos.find((t) => t.id === id) || item.todo;
    }
    const id = resolveId('subtask', item.subtask.id);
    for (const t of todos) {
      for (const s of t.subtasks || []) {
        if (s.id === id) return s;
      }
    }
    return item.subtask;
  }, [isOpen, item, todos, resolveId]);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);
  const copyTimerRef = useRef(null);

  const markCopied = useCallback((key) => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedKey(key);
    copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1600);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isOpen && liveTarget) {
      setTitleValue(liveTarget.title || '');
      setEditingTitle(false);
      setNewSubtaskTitle('');
      setCopiedKey(null);
    }
  }, [isOpen, isTodo, liveTarget?.id]);

  if (!isOpen || !liveTarget) return null;

  const subtasks = isTodo ? liveTarget.subtasks || [] : [];
  const createdRel = formatRelativeTime(liveTarget.created_at);
  const updatedRel = formatRelativeTime(liveTarget.updated_at);
  const completedRel = liveTarget.done ? formatRelativeTime(liveTarget.completed_at) : '';

  const handleSaveTitle = () => {
    const trimmed = titleValue.trim();
    if (trimmed && trimmed !== liveTarget.title) {
      if (isTodo) {
        run(null, () => edit(liveTarget, trimmed));
      } else {
        run(null, () => editSubtask(liveTarget, trimmed));
      }
    }
    setEditingTitle(false);
  };

  const handleToggle = () => {
    if (isTodo) {
      run(null, () => toggle(liveTarget));
    } else {
      run(null, () => toggleSubtask(liveTarget));
    }
  };

  const handleDelete = () => {
    closeActionSheet();
    if (isTodo) {
      run(null, () => remove(liveTarget));
    } else {
      run(null, () => removeSubtask(liveTarget));
    }
  };

  const handleAddSub = (e) => {
    e.preventDefault();
    const trimmed = newSubtaskTitle.trim();
    if (trimmed && isTodo) {
      run(null, () => addSubtask(liveTarget, trimmed));
      setNewSubtaskTitle('');
    }
  };

  const handleAiFix = () => {
    if (isTodo) {
      run('Fixing grammar…', () => aiFix(liveTarget));
    } else {
      run('Fixing grammar…', () => aiFixSubtask(liveTarget));
    }
  };

  const handleCopyItem = async () => {
    const ok = isTodo
      ? await copyTodo(liveTarget, false, { silent: true })
      : await copySubtask(liveTarget, { silent: true });
    if (ok) markCopied('item');
  };

  const handleCopyTree = async () => {
    if (!isTodo) return;
    const ok = await copyTodo(liveTarget, true, { silent: true });
    if (ok) markCopied('tree');
  };

  return (
    <div
      onClick={closeActionSheet}
      className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-end justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-surface border-t border-selected/70 rounded-t-3xl max-h-[85vh] flex flex-col shadow-2xl"
      >
        {/* Handlebar & Close */}
        <div className="flex items-center justify-between px-5 pt-3 pb-2 border-b border-selected/30">
          <div className="w-10 h-1 bg-selected/70 rounded-full mx-auto -mr-1" />
          <button
            type="button"
            onClick={closeActionSheet}
            aria-label="Close drawer"
            className="w-9 h-9 flex items-center justify-center rounded-full text-muted hover:text-fg bg-selected/30 active:scale-95 cursor-pointer ml-auto"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sheet Content Scrollable */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Title row */}
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={handleToggle}
              aria-label={liveTarget.done ? 'Mark open' : 'Mark done'}
              className={`w-10 h-10 rounded-lg flex items-center justify-center border shrink-0 -mt-0.5 transition-all cursor-pointer ${
                liveTarget.done
                  ? 'bg-accent/20 border-accent text-accent font-bold'
                  : 'border-muted/60 text-transparent hover:border-accent'
              }`}
            >
              <Check className="w-4 h-4" />
            </button>

            <div className="flex-1 min-w-0">
              {editingTitle ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={titleValue}
                    autoFocus
                    onChange={(e) => setTitleValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveTitle();
                      if (e.key === 'Escape') setEditingTitle(false);
                    }}
                    className="flex-1 bg-selected/40 text-fg px-3 py-2 rounded-lg border border-accent/60 outline-none text-base font-medium"
                  />
                  <button
                    type="button"
                    onClick={handleSaveTitle}
                    className="min-h-10 px-3.5 py-2 rounded-lg bg-accent text-bg font-semibold text-xs cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 min-h-9">
                  <h3
                    className={`text-base font-medium leading-snug break-words ${
                      liveTarget.done ? 'line-through text-done' : 'text-fg'
                    }`}
                  >
                    {liveTarget.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setTitleValue(liveTarget.title || '');
                      setEditingTitle(true);
                    }}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-accent hover:bg-selected/30 cursor-pointer shrink-0"
                    title="Edit title"
                    aria-label="Edit title"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Relative Metadata */}
          {(createdRel || updatedRel || completedRel) && (
            <div className="text-[11px] font-mono text-muted/80 flex items-center gap-2 flex-wrap -mt-2 pl-12">
              {createdRel && <span>Created {createdRel}</span>}
              {updatedRel && <span>· Updated {updatedRel}</span>}
              {completedRel && <span className="text-success/80">· Done {completedRel}</span>}
            </div>
          )}

          {/* Action Chips */}
          <div className="flex items-center gap-2 flex-wrap pt-1">
            {isTodo && (
              <button
                type="button"
                onClick={() => {
                  closeActionSheet();
                  openTagModal(liveTarget.id);
                }}
                className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl bg-selected/40 text-fg text-xs font-mono border border-selected/70 hover:border-accent active:scale-95 transition-colors cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>Tags ({(liveTarget.tags || []).length})</span>
              </button>
            )}

            {isTodo && (
              <button
                type="button"
                onClick={() => {
                  closeActionSheet();
                  openBreakdownModal(liveTarget);
                }}
                className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl bg-selected/40 text-fg text-xs font-mono border border-selected/70 hover:border-accent active:scale-95 transition-colors cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                <span>Break down</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                closeActionSheet();
                openDescModal(liveTarget, isTodo ? 'todo' : 'subtask', 'view');
              }}
              className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl bg-selected/40 text-fg text-xs font-mono border border-selected/70 hover:border-accent active:scale-95 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>{liveTarget.notes ? 'Notes ✓' : 'Notes'}</span>
            </button>

            <button
              type="button"
              onClick={handleAiFix}
              className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl bg-selected/40 text-fg text-xs font-mono border border-selected/70 hover:border-accent active:scale-95 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>Fix grammar</span>
            </button>

            <CopyChip
              active={copiedKey === 'item'}
              onClick={handleCopyItem}
              icon={Copy}
              label="Copy"
              copiedLabel="Copied"
            />

            {isTodo && subtasks.length > 0 && (
              <CopyChip
                active={copiedKey === 'tree'}
                onClick={handleCopyTree}
                icon={ListTree}
                label={`Copy tree (${subtasks.length})`}
                copiedLabel="Copied tree"
              />
            )}

            {isTodo && (
              <div className="flex items-center gap-1 ml-auto">
                <button
                  type="button"
                  onClick={() => run(null, () => move(liveTarget, -1))}
                  title="Move up (K)"
                  aria-label="Move up"
                  className="w-10 h-10 flex items-center justify-center rounded-xl bg-selected/30 text-muted hover:text-fg active:scale-95 transition-colors cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => run(null, () => move(liveTarget, 1))}
                  title="Move down (J)"
                  aria-label="Move down"
                  className="w-10 h-10 flex items-center justify-center rounded-xl bg-selected/30 text-muted hover:text-fg active:scale-95 transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Subtasks Section (if Todo) */}
          {isTodo && (
            <div className="border-t border-selected/40 pt-3">
              <div className="text-xs font-mono text-muted mb-2">
                Subtasks ({subtasks.length})
              </div>

              {/* Add subtask input */}
              <form onSubmit={handleAddSub} className="flex items-center gap-2 mb-3">
                <CornerDownRight className="w-4 h-4 text-muted/60 shrink-0" />
                <input
                  type="text"
                  placeholder="Add a subtask…"
                  value={newSubtaskTitle}
                  onChange={(e) => setNewSubtaskTitle(e.target.value)}
                  className="flex-1 bg-selected/30 text-fg text-sm min-h-10 px-3 py-1.5 rounded-lg border border-selected/60 outline-none focus:border-accent font-mono"
                />
                <button
                  type="submit"
                  disabled={!newSubtaskTitle.trim()}
                  aria-label="Add subtask"
                  className="w-10 h-10 flex items-center justify-center rounded-lg bg-accent text-bg disabled:opacity-40 cursor-pointer font-bold shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>

              {/* List existing subtasks */}
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {subtasks.map((sub, subIdx) => (
                  <div
                    key={`sheet-sub-${sub.id}`}
                    className="flex items-center justify-between pl-1.5 pr-1 py-1 rounded-lg bg-surface-card/60 border border-selected/30 text-xs min-h-11"
                  >
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => run(null, () => toggleSubtask(sub))}
                        aria-label={sub.done ? 'Mark subtask open' : 'Mark subtask done'}
                        className="w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border font-mono ${
                            sub.done ? 'bg-accent/20 border-accent text-accent' : 'border-muted/50'
                          }`}
                        >
                          {sub.done ? '✓' : ''}
                        </span>
                      </button>
                      <span className={`truncate ${sub.done ? 'line-through text-done' : 'text-fg'}`}>
                        {sub.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0 ml-1">
                      <button
                        type="button"
                        disabled={subIdx === 0}
                        onClick={() => run(null, () => moveSubtask(liveTarget, sub, -1))}
                        title="Move subtask up"
                        aria-label={`Move subtask ${sub.title} up`}
                        className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-fg disabled:opacity-30 active:scale-95 transition-colors cursor-pointer"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={subIdx === subtasks.length - 1}
                        onClick={() => run(null, () => moveSubtask(liveTarget, sub, 1))}
                        title="Move subtask down"
                        aria-label={`Move subtask ${sub.title} down`}
                        className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-fg disabled:opacity-30 active:scale-95 transition-colors cursor-pointer"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => run(null, () => removeSubtask(sub))}
                        title="Delete subtask"
                        aria-label="Delete subtask"
                        className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-error active:scale-95 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Delete Danger Zone */}
          <div className="border-t border-selected/40 pt-4 flex items-center justify-between gap-3">
            <span className="text-xs text-muted/80 font-mono">
              Press <kbd className="px-1.5 py-0.5 rounded bg-selected text-[10px]">d d</kbd> or tap to delete
            </span>
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl bg-error/15 text-error hover:bg-error/30 text-xs font-semibold font-mono active:scale-95 transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete {isTodo ? 'todo' : 'subtask'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CopyChip({ active, onClick, icon: Icon, label, copiedLabel }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl text-xs font-mono border transition-colors active:scale-95 cursor-pointer ${
        active
          ? 'bg-success/15 border-success/40 text-success'
          : 'bg-selected/40 text-fg border-selected/70 hover:border-accent'
      }`}
    >
      {active ? (
        <Check className="w-3.5 h-3.5 text-success shrink-0" />
      ) : (
        <Icon className="w-3.5 h-3.5 text-muted shrink-0" />
      )}
      <span className="inline-grid text-left">
        <span aria-hidden={active} className={`col-start-1 row-start-1 ${active ? 'invisible' : ''}`}>
          {label}
        </span>
        <span aria-hidden={!active} className={`col-start-1 row-start-1 ${active ? '' : 'invisible'}`}>
          {copiedLabel}
        </span>
      </span>
    </button>
  );
}
