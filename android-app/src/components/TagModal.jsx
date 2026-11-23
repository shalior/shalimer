import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { useDragReorder } from '../hooks/useDragReorder';
import { X, Plus, Trash2, Tag as TagIcon, Check, Pencil, ArrowUp, ArrowDown, Archive, ArchiveRestore, ChevronDown, ChevronRight, GripVertical } from 'lucide-react';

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
    toggleTodoTag,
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

  const activeTodo =
    tagModal.open && tagModal.selectedTodoId != null
      ? todos.find((t) => t.id === resolveId('todo', tagModal.selectedTodoId))
      : tagModal.open && current?.kind === 'todo'
      ? current.todo
      : null;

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

  useEffect(() => {
    if (tagModal.open) {
      setErrorMsg('');
      setNewTagName('');
      setEditingTagId(null);
      setConfirmDeleteId(null);
      setShowArchived(false);
    }
  }, [tagModal.open]);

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

  return (
    <div
      onClick={closeTagModal}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-surface border border-selected/80 rounded-2xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-selected/40">
          <div className="flex items-center gap-2 min-w-0">
            <TagIcon className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-bold text-fg font-mono uppercase tracking-wider truncate">
              {activeTodo ? `Tags · ${activeTodo.title}` : 'Manage Tags'}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeTagModal}
            aria-label="Close tags"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-fg hover:bg-selected/40 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Existing Tags List */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto space-y-2 max-h-68 px-1">
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {liveMessage}
          </div>

          {activeTags.length === 0 ? (
            <div className="text-center py-6 text-muted font-mono text-xs">
              No active tags created yet.
            </div>
          ) : (
            <div ref={tagListRef} className="tag-reorder-list space-y-2">
              {activeTags.map((tag, idx) => {
                const hasTag = activeTodo
                  ? (activeTodo.tags || []).some((t) => t.id === tag.id)
                  : false;
                const color = tag.color || '#7aa2f7';
                const tagCount = tagCounts[tag.id] || 0;
                const isEditing = editingTagId === tag.id;
                const isConfirmingDelete = confirmDeleteId === tag.id;
                const isTagDragging = draggingId === tag.id;
                const isKeyboardGrabbed = keyboardGrabbedId === tag.id;

                return (
                  <div
                    key={`tag-row-${tag.id}`}
                    ref={registerItem(tag.id)}
                    data-tag-id={tag.id}
                    data-dragging={isTagDragging ? 'true' : undefined}
                    data-keyboard-grabbed={isKeyboardGrabbed ? 'true' : undefined}
                    style={{ '--tag-color': color }}
                    className="tag-row tag-reorder-item p-2.5 rounded-xl bg-surface-card/60 border border-selected/40 text-xs font-mono space-y-2 scroll-my-3"
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full bg-surface text-fg text-xs font-mono px-3 py-2 rounded-lg border border-accent outline-none"
                        />
                        <div className="flex items-center gap-2 flex-wrap">
                          {PRESET_COLORS.map((c) => (
                            <button
                              key={c.hex}
                              type="button"
                              onClick={() => setEditColor(c.hex)}
                              aria-label={`Select color ${c.name}`}
                              className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                                editColor === c.hex ? 'scale-115 ring-2 ring-fg' : 'opacity-70 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: c.hex }}
                            />
                          ))}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingTagId(null)}
                            className="px-3 py-1.5 rounded-lg bg-selected text-muted text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(tag.id)}
                            className="px-3 py-1.5 rounded-lg bg-accent text-[#1a1b26] font-bold text-xs cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        {activeTags.length > 1 && (
                          <button
                            ref={registerHandle(tag.id)}
                            type="button"
                            aria-label={`Reorder #${tag.name}, position ${idx + 1} of ${activeTags.length}`}
                            aria-pressed={isKeyboardGrabbed}
                            title="Drag to reorder"
                            onPointerDown={(e) => handlePointerDown(e, tag, idx)}
                            onKeyDown={(e) => handleKeyDown(e, tag, idx)}
                            onBlur={() => handleBlur(tag)}
                            className="tag-drag-handle w-8 h-8 -ml-1 flex items-center justify-center rounded-lg text-muted shrink-0"
                          >
                            <GripVertical className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (activeTodo) {
                              run(null, () => toggleTodoTag(activeTodo, tag.id));
                            }
                          }}
                          className={`flex items-center gap-2 flex-1 min-w-0 text-left ${
                            activeTodo ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span className="font-medium text-fg truncate">#{tag.name}</span>
                          <span className="text-[10px] text-muted shrink-0">({tagCount})</span>
                          {activeTodo && hasTag && (
                            <span className="ml-auto px-1.5 py-0.5 rounded text-[10px] bg-accent/20 text-accent border border-accent/40 font-bold flex items-center gap-1 shrink-0">
                              <Check className="w-3 h-3" /> Attached
                            </span>
                          )}
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {isConfirmingDelete ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  run(null, () => deleteTag(tag));
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-error/25 text-error font-bold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-selected text-muted hover:text-fg cursor-pointer"
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => run(null, () => moveTag(tag, -1))}
                                aria-label="Move tag up"
                                className="w-8 h-8 flex items-center justify-center text-muted hover:text-fg hover:bg-selected/50 disabled:opacity-30 rounded-lg cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeTags.length - 1}
                                onClick={() => run(null, () => moveTag(tag, 1))}
                                aria-label="Move tag down"
                                className="w-8 h-8 flex items-center justify-center text-muted hover:text-fg hover:bg-selected/50 disabled:opacity-30 rounded-lg cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditing(tag)}
                                aria-label="Edit tag"
                                className="w-8 h-8 flex items-center justify-center text-muted hover:text-accent hover:bg-selected/50 rounded-lg cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => run(null, () => archiveTag(tag))}
                                aria-label="Archive tag"
                                title="Archive tag"
                                className="w-8 h-8 flex items-center justify-center text-muted hover:text-accent hover:bg-selected/50 rounded-lg cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTagId(null);
                                  setConfirmDeleteId(tag.id);
                                }}
                                aria-label="Delete tag"
                                className="w-8 h-8 flex items-center justify-center text-muted hover:text-error hover:bg-error/10 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Archived Tags Section */}
          {archivedTags.length > 0 && (
            <div className="pt-2 border-t border-selected/40 space-y-2">
              <button
                type="button"
                onClick={() => setShowArchived((prev) => !prev)}
                className="flex items-center justify-between w-full px-3 py-2 rounded-xl bg-surface-card/40 border border-selected/40 text-muted active:bg-selected/50 text-xs font-mono transition-colors cursor-pointer select-none"
              >
                <span className="flex items-center gap-2 font-medium">
                  {showArchived ? <ChevronDown className="w-3.5 h-3.5 text-muted" /> : <ChevronRight className="w-3.5 h-3.5 text-muted" />}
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
                <div className="space-y-2">
                  {archivedTags.map((tag) => {
                    const tagCount = tagCounts[tag.id] || 0;
                    const isConfirmingDelete = confirmDeleteId === tag.id;
                    const color = tag.color || '#7aa2f7';

                    return (
                      <div
                        key={`archived-tag-${tag.id}`}
                        className="p-2.5 rounded-xl bg-surface-card/30 border border-dashed border-selected/40 text-xs font-mono flex items-center justify-between gap-2 opacity-80"
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 opacity-60"
                            style={{ backgroundColor: color }}
                          />
                          <span className="font-medium text-muted truncate line-through">
                            #{tag.name}
                          </span>
                          <span className="text-[10px] text-muted/70 shrink-0">({tagCount})</span>
                          <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-selected/60 text-muted/80 font-mono border border-selected/60">
                            Archived
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isConfirmingDelete ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  run(null, () => deleteTag(tag));
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-error/25 text-error font-bold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-selected text-muted hover:text-fg cursor-pointer"
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => run(null, () => unarchiveTag(tag))}
                                className="px-2.5 py-1.5 rounded-lg bg-accent/20 active:bg-accent text-accent active:text-[#1a1b26] font-semibold text-xs border border-accent/40 cursor-pointer flex items-center gap-1"
                                title="Unarchive tag"
                              >
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                <span>Unarchive</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTagId(null);
                                  setConfirmDeleteId(tag.id);
                                }}
                                aria-label="Delete tag"
                                className="w-8 h-8 flex items-center justify-center text-muted hover:text-error active:bg-error/10 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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

        {/* Create Tag Form */}
        <form onSubmit={handleCreate} className="border-t border-selected/40 pt-3 space-y-3">
          <div className="text-xs font-mono text-muted uppercase">Create New Tag</div>

          {errorMsg && (
            <div className="text-xs text-error font-mono">{errorMsg}</div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              placeholder="Tag name (e.g. work, bug)"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              className="flex-1 bg-selected/30 text-fg text-xs font-mono px-3 py-2 rounded-xl border border-selected/70 focus:border-accent outline-none"
            />

            <button
              type="submit"
              disabled={!newTagName.trim()}
              className="px-4 py-2 rounded-xl bg-accent text-[#1a1b26] font-semibold text-xs font-mono flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-md"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>

          {/* Color Presets */}
          <div className="flex items-center gap-2 pt-1 flex-wrap">
            {PRESET_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setNewTagColor(c.hex)}
                className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                  newTagColor === c.hex ? 'scale-125 ring-2 ring-fg' : 'hover:scale-110'
                }`}
                style={{ backgroundColor: c.hex }}
                title={c.name}
              />
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
