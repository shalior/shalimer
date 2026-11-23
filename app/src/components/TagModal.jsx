import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { useDragReorder } from '../hooks/useDragReorder';

const PRESET_COLORS = [
  { name: 'Blue', hex: '#7aa2f7' },
  { name: 'Cyan', hex: '#7dcfff' },
  { name: 'Green', hex: '#9ece6a' },
  { name: 'Yellow', hex: '#e0af68' },
  { name: 'Orange', hex: '#ff9e64' },
  { name: 'Red', hex: '#f7768e' },
  { name: 'Purple', hex: '#bb9af7' },
  { name: 'Magenta', hex: '#f778ba' },
];

const getTagId = (tag) => tag.id;
const getTagLabel = (tag) => `#${tag.name}`;

const GRIP_ICON = (
  <svg
    className="w-3.5 h-3.5"
    viewBox="0 0 16 16"
    fill="currentColor"
    aria-hidden="true"
  >
    <circle cx="5.5" cy="3.5" r="1.15" />
    <circle cx="10.5" cy="3.5" r="1.15" />
    <circle cx="5.5" cy="8" r="1.15" />
    <circle cx="10.5" cy="8" r="1.15" />
    <circle cx="5.5" cy="12.5" r="1.15" />
    <circle cx="10.5" cy="12.5" r="1.15" />
  </svg>
);

export function TagModal() {
  const {
    tagModal,
    closeTagModal,
    tags,
    activeTags,
    todos,
    resolveId,
    current,
    createTag,
    updateTag,
    archiveTag,
    unarchiveTag,
    deleteTag,
    moveTag,
    reorderTags,
    addTagToTodo,
    batchAddTag,
    toggleTodoTag,
    exitVisualMode,
    run,
    say,
  } = useTodo();

  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(PRESET_COLORS[0].hex);
  const [editingTagId, setEditingTagId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const inputRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const tagListRef = useRef(null);

  const handleReorderTags = useCallback(
    (nextIds) => {
      run(null, () => reorderTags(nextIds));
    },
    [run, reorderTags]
  );

  const {
    draggingId,
    keyboardGrabbedId,
    liveMessage,
    registerItem,
    registerHandle,
    handlePointerDown,
    handleKeyDown,
    handleBlur,
  } = useDragReorder({
    items: activeTags,
    getId: getTagId,
    getLabel: getTagLabel,
    axis: 'vertical',
    holdDelayMs: 0,
    touchHoldDelayMs: 0,
    scrollContainerRef,
    listRef: tagListRef,
    onReorder: handleReorderTags,
    onStatus: say,
    disabled: !tagModal.open || editingTagId != null,
  });

  const archivedTags = useMemo(() => tags.filter((t) => t.archived), [tags]);

  useEffect(() => {
    if (tagModal.open) {
      inputRef.current?.focus();
      setErrorMsg('');
      setEditingTagId(null);
      setConfirmDeleteId(null);
      setShowArchived(false);
    }
  }, [tagModal.open]);

  const batchTodos = useMemo(() => {
    if (!tagModal.open || !Array.isArray(tagModal.batchTodoIds) || tagModal.batchTodoIds.length === 0) {
      return [];
    }
    const idSet = new Set(tagModal.batchTodoIds.map((id) => resolveId('todo', id)));
    return todos.filter((t) => idSet.has(t.id));
  }, [tagModal.open, tagModal.batchTodoIds, todos, resolveId]);

  // Selected todo context if opened for a specific todo or while a todo is selected
  const activeTodo =
    batchTodos.length === 0 && tagModal.open && tagModal.selectedTodoId != null
      ? todos.find((t) => t.id === resolveId('todo', tagModal.selectedTodoId))
      : batchTodos.length === 0 && tagModal.open && current?.kind === 'todo'
      ? current.todo
      : null;

  // Memoize task counts per tag for O(1) lookup
  const tagCounts = useMemo(() => {
    if (!tagModal.open) return {};
    const counts = {};
    for (const t of todos) {
      for (const tag of t.tags || []) {
        counts[tag.id] = (counts[tag.id] || 0) + 1;
      }
    }
    return counts;
  }, [todos, tagModal.open]);

  if (!tagModal.open) return null;

  const handleCreate = async (e) => {
    e?.preventDefault();
    const trimmed = newTagName.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a tag name.');
      return;
    }
    setErrorMsg('');
    await run(null, async () => {
      try {
        await createTag(trimmed, newTagColor);
        setNewTagName('');
        if (batchTodos.length > 0) {
          const msg = await batchAddTag(batchTodos, trimmed);
          exitVisualMode?.();
          return msg;
        }
        // If an active todo was targeted, directly attach this newly created tag
        if (tagModal.selectedTodoId != null && activeTodo) {
          await addTagToTodo(activeTodo, trimmed);
        }
      } catch (err) {
        setErrorMsg(err.message || 'Failed to create tag');
      }
    });
  };

  const startEditing = (tag) => {
    setConfirmDeleteId(null);
    setEditingTagId(tag.id);
    setEditName(tag.name);
    setEditColor(tag.color || PRESET_COLORS[0].hex);
  };

  const handleSaveEdit = async (tagId) => {
    const trimmed = editName.trim();
    if (!trimmed) return;
    await run(null, async () => {
      try {
        await updateTag(tagId, { name: trimmed, color: editColor });
        setEditingTagId(null);
      } catch (err) {
        setErrorMsg(err.message || 'Failed to update tag');
      }
    });
  };

  const handleConfirmDelete = (tag) => {
    setConfirmDeleteId(null);
    run(null, () => deleteTag(tag));
  };

  const handleToggleTagOnTodo = async (tag) => {
    if (!activeTodo) return;
    await run(null, () => toggleTodoTag(activeTodo, tag.id));
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 font-mono text-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeTagModal();
      }}
    >
      <div
        id="tag-modal"
        className="w-full max-w-xl bg-bg/95 border border-selected/80 rounded-lg shadow-2xl p-6 flex flex-col max-h-[85vh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-selected/80">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-accent" />
            <h2 className="m-0 text-base font-semibold text-accent tracking-wide uppercase">
              Manage Tags
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-muted text-[11px] select-none">
              press <kbd className="px-1.5 py-0.5 rounded bg-selected text-accent font-semibold border border-selected">Esc</kbd> to close
            </span>
            <button
              type="button"
              onClick={closeTagModal}
              className="text-muted hover:text-fg text-sm cursor-pointer px-1 leading-none"
              title="Close (Esc)"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div ref={scrollContainerRef} className="overflow-y-auto space-y-5 flex-1 px-1">
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {liveMessage}
          </div>
          {/* Batch Visual Mode Quick Tagging */}
          {batchTodos.length > 0 && (
            <div className="bg-surface/60 border border-accent/50 rounded-md p-3">
              <div className="text-[11px] text-accent uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Apply tag to {batchTodos.length} selected {batchTodos.length === 1 ? 'task' : 'tasks'}</span>
                <span className="text-muted text-[10px]">click to apply</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeTags.length === 0 ? (
                  <span className="text-muted/70 text-[11px] italic">No active tags created yet.</span>
                ) : (
                  activeTags.map((tag) => {
                    const countOnBatch = batchTodos.filter((bt) =>
                      (bt.tags || []).some((t) => t.id === tag.id)
                    ).length;
                    const allHave = countOnBatch === batchTodos.length;
                    const tagColor = tag.color || '#7aa2f7';
                    return (
                      <button
                        key={`batch-toggle-${tag.id}`}
                        type="button"
                        onClick={async () => {
                          await run(null, () => batchAddTag(batchTodos, tag.id));
                          exitVisualMode?.();
                          closeTagModal();
                        }}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-all cursor-pointer border ${
                          allHave
                            ? 'bg-selected text-fg font-medium border-accent'
                            : 'bg-surface/80 text-muted hover:text-fg border-selected/50'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: tagColor }}
                        />
                        <span>#{tag.name}</span>
                        {countOnBatch > 0 && (
                          <span className="text-accent text-[10px]">
                            ({countOnBatch}/{batchTodos.length})
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Active Todo Quick Tagging */}
          {activeTodo && (
            <div className="bg-surface/60 border border-selected/70 rounded-md p-3">
              <div className="text-[11px] text-muted uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Tags for task: <span className="text-fg font-semibold truncate max-w-xs">{activeTodo.title}</span></span>
                <span className="text-accent/80 text-[10px]">click to toggle</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeTags.length === 0 ? (
                  <span className="text-muted/70 text-[11px] italic">No active tags created yet.</span>
                ) : (
                  activeTags.map((tag) => {
                    const isAttached = (activeTodo.tags || []).some((t) => t.id === tag.id);
                    const tagColor = tag.color || '#7aa2f7';
                    return (
                      <button
                        key={`toggle-${tag.id}`}
                        type="button"
                        onClick={() => handleToggleTagOnTodo(tag)}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-all cursor-pointer border ${
                          isAttached
                            ? 'bg-selected text-fg font-medium border-accent'
                            : 'bg-surface/80 text-muted hover:text-fg border-selected/50'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: tagColor }}
                        />
                        <span>#{tag.name}</span>
                        {isAttached && <span className="text-accent font-bold">✓</span>}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Create New Tag */}
          <form onSubmit={handleCreate} className="space-y-3 bg-surface/30 p-3 rounded-md border border-selected/50">
            <div className="text-[11px] font-semibold text-accent uppercase tracking-wider">
              Create New Tag
            </div>

            <div className="flex items-center gap-2">
              <span className="text-muted font-bold text-sm">#</span>
              <input
                ref={inputRef}
                type="text"
                placeholder="tag-name (e.g. urgent, backend, personal)"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                className="flex-1 bg-surface border border-selected/80 rounded px-2.5 py-1 text-fg placeholder:text-muted/50 focus:border-accent focus:outline-none text-xs"
              />
              <button
                type="submit"
                className="px-3 py-1 bg-accent hover:bg-accent-hover text-bg font-bold rounded cursor-pointer transition-colors text-xs"
              >
                Add Tag
              </button>
            </div>

            {/* Color Swatches */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-muted text-[11px] mr-1">Color:</span>
              {PRESET_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setNewTagColor(c.hex)}
                  title={c.name}
                  className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                    newTagColor === c.hex ? 'ring-2 ring-fg scale-110' : 'opacity-70 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            {errorMsg && <div className="text-error text-xs font-semibold">{errorMsg}</div>}
          </form>

          {/* Existing Tags List */}
          <div>
            <div className="text-[11px] font-semibold text-accent uppercase tracking-wider mb-2">
              Tags List{' '}
              <span className="text-muted font-normal text-[10px] lowercase">
                ({activeTags.length > 1 ? 'drag to reorder · ' : ''}order determines 1–9 shortcuts)
              </span>
            </div>

            {activeTags.length === 0 ? (
              <div className="text-muted text-center py-4 border border-dashed border-selected/50 rounded">
                No active tags created yet. Use the form above to add your first tag.
              </div>
            ) : (
              <div ref={tagListRef} className="tag-reorder-list space-y-1.5">
                {activeTags.map((tag, idx) => {
                  const hotkey = idx + 2 <= 9 ? `Alt+${idx + 2} / Ctrl+b ${idx + 2}` : null;
                  const tagCount = tagCounts[tag.id] || 0;
                  const isEditing = editingTagId === tag.id;
                  const isTagDragging = draggingId === tag.id;
                  const isKeyboardGrabbed = keyboardGrabbedId === tag.id;
                  const tagColor = tag.color || '#7aa2f7';

                  return (
                    <div
                      key={`tag-row-${tag.id}`}
                      ref={registerItem(tag.id)}
                      data-tag-id={tag.id}
                      data-tag-name={tag.name}
                      data-dragging={isTagDragging ? 'true' : undefined}
                      data-keyboard-grabbed={isKeyboardGrabbed ? 'true' : undefined}
                      style={{ '--tag-color': tagColor }}
                      className="tag-row tag-reorder-item p-2 rounded bg-surface/40 border border-selected/40 hover:border-selected/80 transition-colors flex flex-col gap-1.5 scroll-my-3"
                    >
                      {isEditing ? (
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="flex-1 bg-surface border border-accent rounded px-2 py-0.5 text-xs text-fg"
                          />
                          <div className="flex items-center gap-1">
                            {PRESET_COLORS.map((c) => (
                              <button
                                key={c.hex}
                                type="button"
                                onClick={() => setEditColor(c.hex)}
                                className={`w-4 h-4 rounded-full cursor-pointer ${
                                  editColor === c.hex ? 'ring-2 ring-fg' : 'opacity-70'
                                }`}
                                style={{ backgroundColor: c.hex }}
                              />
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(tag.id)}
                            className="px-2 py-0.5 rounded bg-accent text-bg font-bold text-xs"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTagId(null)}
                            className="px-2 py-0.5 rounded bg-selected text-muted text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              {activeTags.length > 1 && (
                                <button
                                  ref={registerHandle(tag.id)}
                                  type="button"
                                  aria-label={`Reorder #${tag.name}, position ${idx + 1} of ${activeTags.length}`}
                                  aria-pressed={isKeyboardGrabbed}
                                  title="Drag to reorder (or Space + Arrows)"
                                  onPointerDown={(e) => handlePointerDown(e, tag, idx)}
                                  onKeyDown={(e) => handleKeyDown(e, tag, idx)}
                                  onBlur={() => handleBlur(tag)}
                                  className="tag-drag-handle px-1 py-1 -ml-0.5 rounded text-muted flex items-center justify-center shrink-0"
                                >
                                  {GRIP_ICON}
                                </button>
                              )}
                              {hotkey && (
                                <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-bold text-[10px] border border-selected shrink-0">
                                  {idx + 2}
                                </kbd>
                              )}
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: tagColor }}
                              />
                              <span className="font-semibold text-fg truncate">
                                #{tag.name}
                              </span>
                              <span className="text-[10px] text-muted">
                                ({tagCount})
                              </span>
                              {isKeyboardGrabbed && (
                                <span
                                  aria-hidden="true"
                                  className="text-[10px] text-accent/90 ml-1 truncate"
                                >
                                  ↑↓ move · Space drop · Esc cancel
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {confirmDeleteId === tag.id ? (
                                <>
                                  <span className="text-[10px] text-error mr-0.5 select-none">Delete?</span>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDelete(tag)}
                                    className="px-2 py-0.5 rounded bg-error/25 hover:bg-error/40 text-error font-semibold cursor-pointer"
                                    title="Confirm delete tag"
                                  >
                                    Yes
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-0.5 rounded bg-selected text-muted hover:text-fg cursor-pointer"
                                    title="Cancel delete"
                                  >
                                    No
                                  </button>
                                </>
                              ) : (
                                <>
                                  {/* Move Up */}
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => run(null, () => moveTag(tag, -1))}
                                    className="px-1.5 py-0.5 rounded bg-selected/50 hover:bg-selected disabled:opacity-30 text-fg cursor-pointer"
                                    title="Move up (earlier shortcut)"
                                  >
                                    ↑
                                  </button>
                                  {/* Move Down */}
                                  <button
                                    type="button"
                                    disabled={idx === activeTags.length - 1}
                                    onClick={() => run(null, () => moveTag(tag, 1))}
                                    className="px-1.5 py-0.5 rounded bg-selected/50 hover:bg-selected disabled:opacity-30 text-fg cursor-pointer"
                                    title="Move down (later shortcut)"
                                  >
                                    ↓
                                  </button>
                                  {/* Edit */}
                                  <button
                                    type="button"
                                    onClick={() => startEditing(tag)}
                                    className="px-1.5 py-0.5 rounded bg-selected/50 hover:bg-selected text-muted hover:text-fg cursor-pointer"
                                    title="Edit tag"
                                  >
                                    ✎
                                  </button>
                                  {/* Archive */}
                                  <button
                                    type="button"
                                    onClick={() => run(null, () => archiveTag(tag))}
                                    className="px-1.5 py-0.5 rounded bg-selected/50 hover:bg-selected text-muted hover:text-accent cursor-pointer transition-colors"
                                    title="Archive tag (hides from navigation and lists)"
                                  >
                                    ⊟
                                  </button>
                                  {/* Delete */}
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(tag.id)}
                                    className="px-1.5 py-0.5 rounded bg-selected/50 hover:bg-error/30 text-muted hover:text-error cursor-pointer"
                                    title="Delete tag"
                                  >
                                    ✕
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Archived Tags Section */}
            {archivedTags.length > 0 && (
              <div className="mt-4 pt-3 border-t border-selected/40 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowArchived((prev) => !prev)}
                  className="flex items-center justify-between w-full px-2.5 py-1.5 rounded bg-surface/30 hover:bg-surface/60 border border-selected/40 text-muted hover:text-fg text-xs transition-colors cursor-pointer select-none"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <span className="text-[10px] font-mono text-muted">{showArchived ? '▾' : '▸'}</span>
                    <span>Archived Tags</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-selected text-[10px] text-muted font-mono">
                      {archivedTags.length}
                    </span>
                  </span>
                  <span className="text-[10px] text-muted/70 lowercase font-mono">
                    {showArchived ? 'hide' : 'show'}
                  </span>
                </button>

                {showArchived && (
                  <div className="space-y-1.5">
                    {archivedTags.map((tag) => {
                      const tagCount = tagCounts[tag.id] || 0;
                      return (
                        <div
                          key={`archived-tag-${tag.id}`}
                          data-tag-name={tag.name}
                          className="tag-row p-2 rounded bg-surface/20 border border-dashed border-selected/40 flex items-center justify-between gap-2 opacity-80 hover:opacity-100 transition-opacity"
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 opacity-60"
                              style={{ backgroundColor: tag.color || '#7aa2f7' }}
                            />
                            <span className="font-semibold text-muted truncate line-through">
                              #{tag.name}
                            </span>
                            <span className="text-[10px] text-muted/70">
                              ({tagCount} {tagCount === 1 ? 'task' : 'tasks'})
                            </span>
                            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.2 rounded bg-selected/60 text-muted/80 font-mono border border-selected/60">
                              Archived
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {confirmDeleteId === tag.id ? (
                              <>
                                <span className="text-[10px] text-error mr-0.5 select-none">Delete?</span>
                                <button
                                  type="button"
                                  onClick={() => handleConfirmDelete(tag)}
                                  className="px-2 py-0.5 rounded bg-error/25 hover:bg-error/40 text-error font-semibold cursor-pointer"
                                  title="Confirm delete tag"
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-0.5 rounded bg-selected text-muted hover:text-fg cursor-pointer"
                                  title="Cancel delete"
                                >
                                  No
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => run(null, () => unarchiveTag(tag))}
                                  className="px-1.5 py-0.5 rounded bg-accent/20 hover:bg-accent text-accent hover:text-bg border border-accent/40 cursor-pointer transition-colors"
                                  title="Unarchive tag (restore to active navigation and lists)"
                                >
                                  ↩
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(tag.id)}
                                  className="px-1.5 py-0.5 rounded bg-selected/50 hover:bg-error/30 text-muted hover:text-error cursor-pointer"
                                  title="Delete tag permanently"
                                >
                                  ✕
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
