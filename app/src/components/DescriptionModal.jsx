import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';
import { renderMarkdown, toggleMarkdownChecklist, formatRelativeTime } from '../utils/markdown';

export function DescriptionModal() {
  const {
    descModal,
    closeDescModal,
    todos,
    resolveId,
    updateTodoNotes,
    updateSubtaskNotes,
    run,
  } = useTodo();

  // Find latest state of item from todos array
  const liveItem = useMemo(() => {
    if (!descModal.open || !descModal.item) return null;
    if (descModal.kind === 'todo') {
      const id = resolveId('todo', descModal.item.id);
      return todos.find((t) => t.id === id) || descModal.item;
    }
    if (descModal.kind === 'subtask') {
      const id = resolveId('subtask', descModal.item.id);
      for (const t of todos) {
        for (const s of t.subtasks || []) {
          if (s.id === id) return s;
        }
      }
      return descModal.item;
    }
    return descModal.item;
  }, [descModal.open, descModal.item, descModal.kind, todos, resolveId]);

  const [mode, setMode] = useState('view'); // 'view' | 'edit'
  const [draft, setDraft] = useState('');
  const [showPreviewInEdit, setShowPreviewInEdit] = useState(false);
  const textareaRef = useRef(null);

  // Sync draft and mode when modal opens or item changes
  useEffect(() => {
    if (descModal.open && liveItem) {
      setDraft(liveItem.notes || '');
      setMode(descModal.mode || (liveItem.notes ? 'view' : 'edit'));
      setShowPreviewInEdit(false);
    }
  }, [descModal.open, descModal.mode, liveItem?.id]);

  // Keep draft synced with external or checklist updates while in view mode
  useEffect(() => {
    if (descModal.open && liveItem && mode === 'view') {
      setDraft(liveItem.notes || '');
    }
  }, [descModal.open, liveItem?.notes, mode]);

  // Focus textarea when entering edit mode
  useEffect(() => {
    if (descModal.open && mode === 'edit') {
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 50);
    }
  }, [descModal.open, mode]);

  const handleSave = async () => {
    if (!liveItem) return;
    const trimmed = draft.trim();
    const newNotes = trimmed.length > 0 ? trimmed : null;

    await run(null, async () => {
      if (descModal.kind === 'todo') {
        await updateTodoNotes(liveItem, newNotes);
        return `Saved description for "${liveItem.title}"`;
      } else {
        await updateSubtaskNotes(liveItem, newNotes);
        return `Saved description for subtask "${liveItem.title}"`;
      }
    });

    setMode('view');
  };

  useEffect(() => {
    if (!descModal.open || !liveItem) return;
    function onDocKeyDown(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        if (mode === 'edit' && liveItem.notes) {
          setDraft(liveItem.notes || '');
          setMode('view');
        } else {
          closeDescModal();
        }
      } else if (mode === 'view' && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        setMode('edit');
      } else if (mode === 'edit' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handleSave();
      }
    }
    document.addEventListener('keydown', onDocKeyDown);
    return () => document.removeEventListener('keydown', onDocKeyDown);
  }, [descModal.open, mode, liveItem, draft]);

  if (!descModal.open || !liveItem) return null;

  const isTodo = descModal.kind === 'todo';
  const charCount = draft.length;
  const lineCount = draft ? draft.split('\n').length : 0;
  const createdRel = formatRelativeTime(liveItem.created_at);
  const updatedRel = formatRelativeTime(liveItem.updated_at);
  const completedRel = liveItem.done ? formatRelativeTime(liveItem.completed_at) : '';

  const handleMarkdownClick = (e) => {
    const checkbox = e.target?.closest?.('input[type="checkbox"][data-checkbox-index]');
    if (!checkbox || !liveItem) return;
    e.preventDefault();
    const idx = Number.parseInt(checkbox.getAttribute('data-checkbox-index'), 10);
    if (Number.isNaN(idx) || idx < 0) return;
    const nextNotes = toggleMarkdownChecklist(liveItem.notes || '', idx);
    if (nextNotes === (liveItem.notes || '')) return;
    run(null, async () => {
      if (descModal.kind === 'todo') {
        await updateTodoNotes(liveItem, nextNotes);
      } else {
        await updateSubtaskNotes(liveItem, nextNotes);
      }
      return 'Updated checklist. u to undo.';
    });
  };

  return (
    <div
      id="desc-modal-backdrop"
      className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 font-mono animate-in fade-in duration-150"
      onClick={closeDescModal}
      tabIndex={-1}
    >
      <div
        id="description-modal"
        className="w-full max-w-2xl max-h-[85vh] bg-surface border border-selected/80 rounded-lg shadow-2xl flex flex-col overflow-hidden text-fg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-selected/60 bg-surface/80">
          <div className="flex items-center gap-2.5 min-w-0 pr-3">
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wider shrink-0 border ${
                isTodo
                  ? 'bg-accent/15 text-accent border-accent/40'
                  : 'bg-[#7dcfff]/15 text-[#7dcfff] border-[#7dcfff]/40'
              }`}
            >
              {isTodo ? 'TASK' : 'SUBTASK'}
            </span>
            <span className="font-semibold text-sm tracking-wide text-fg truncate" title={liveItem.title}>
              {liveItem.title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* View / Edit Mode Switcher */}
            <div className="flex items-center bg-selected/40 rounded-md p-0.5 border border-selected/60 text-xs">
              <button
                type="button"
                onClick={() => setMode('view')}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer flex items-center gap-1.5 ${
                  mode === 'view'
                    ? 'bg-selected text-accent font-semibold shadow-xs'
                    : 'text-muted hover:text-fg'
                }`}
                title="View rendered Markdown (press e to edit)"
              >
                <span>View</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer flex items-center gap-1.5 ${
                  mode === 'edit'
                    ? 'bg-selected text-accent font-semibold shadow-xs'
                    : 'text-muted hover:text-fg'
                }`}
                title="Edit raw Markdown"
              >
                <span>Edit</span>
              </button>
            </div>

            {/* Close button */}
            <button
              type="button"
              onClick={closeDescModal}
              className="p-1 rounded text-muted hover:text-fg hover:bg-selected/50 transition-colors cursor-pointer"
              title="Close (Esc)"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Metadata bar */}
        {(createdRel || updatedRel || completedRel) && (
          <div className="px-4 py-1.5 border-b border-selected/40 bg-surface/40 text-[11px] font-mono text-muted flex items-center gap-3 flex-wrap">
            {createdRel && <span>Created {createdRel}</span>}
            {updatedRel && <span>· Updated {updatedRel}</span>}
            {completedRel && <span className="text-success/80">· Done {completedRel}</span>}
          </div>
        )}

        {/* Content Body */}
        {mode === 'view' ? (
          <div className="p-6 overflow-y-auto flex-1 min-h-[220px] max-h-[60vh] select-text">
            {liveItem.notes ? (
              <div
                onClick={handleMarkdownClick}
                className="markdown-body"
                dangerouslySetInnerHTML={{
                  __html: renderMarkdown(liveItem.notes, { interactiveCheckboxes: true }),
                }}
              />
            ) : (
              <div className="py-12 flex flex-col items-center justify-center text-center text-muted">
                <div className="w-10 h-10 rounded-full flex items-center justify-center mb-3 bg-selected/40 border border-selected/60 text-accent font-bold text-base">
                  MD
                </div>
                <p className="text-sm text-fg/90 font-medium mb-1">
                  No description for this {isTodo ? 'task' : 'subtask'}
                </p>
                <p className="text-xs text-muted max-w-sm mb-4 leading-relaxed">
                  Add formatted Markdown notes, documentation, checklists, code blocks, or references.
                </p>
                <button
                  type="button"
                  onClick={() => setMode('edit')}
                  className="px-3.5 py-1.5 rounded-md bg-accent text-bg font-semibold text-xs hover:bg-accent-hover transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  <span>Write Description</span>
                  <kbd className="px-1 py-0.2 rounded bg-black/20 text-bg text-[10px]">e</kbd>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col flex-1 min-h-[300px]">
            {/* Editor toolbar */}
            <div className="flex items-center justify-between px-4 py-1.5 bg-surface/50 border-b border-selected/40 text-[11px] text-muted">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-fg/70">Markdown Editor</span>
                <span>{charCount} characters · {lineCount} lines</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewInEdit(!showPreviewInEdit)}
                className="hover:text-accent cursor-pointer transition-colors"
              >
                {showPreviewInEdit ? 'Hide Live Preview' : 'Show Live Preview'}
              </button>
            </div>

            <div className="flex-1 flex min-h-[250px] max-h-[55vh] overflow-hidden">
              {/* Textarea */}
              <div className={`flex-1 p-3 flex flex-col ${showPreviewInEdit ? 'w-1/2 border-r border-selected/50' : 'w-full'}`}>
                <textarea
                  ref={textareaRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`# Description for "${liveItem.title}"\n\nWrite details, checklists, or code snippets...\n- [ ] Task 1\n- [ ] Task 2`}
                  className="w-full flex-1 p-3 bg-bg text-fg font-mono text-xs leading-relaxed border border-selected/60 rounded-md focus:outline-none focus:border-accent resize-none placeholder:text-muted/50"
                  spellCheck="false"
                />
              </div>

              {/* Side-by-side Live Preview */}
              {showPreviewInEdit && (
                <div className="w-1/2 p-4 overflow-y-auto bg-surface/30 select-text">
                  <div className="text-[10px] uppercase font-bold text-accent mb-2 pb-1 border-b border-selected/40">
                    Live Preview
                  </div>
                  <div
                    className="markdown-body text-xs"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(draft) }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-selected/60 bg-surface/90 text-xs">
          <div className="text-muted text-[11px]">
            {mode === 'view' ? (
              <span>
                Press <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">e</kbd> to edit · <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Esc</kbd> to close
              </span>
            ) : (
              <span>
                Press <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Ctrl+Enter</kbd> to save · <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Esc</kbd> to cancel
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {mode === 'view' ? (
              <button
                type="button"
                onClick={() => setMode('edit')}
                className="px-3 py-1 rounded bg-selected text-fg hover:bg-selected/80 hover:text-accent transition-colors cursor-pointer text-xs font-semibold"
              >
                Edit Description
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(liveItem.notes || '');
                    setMode('view');
                  }}
                  className="px-3 py-1 rounded text-muted hover:text-fg hover:bg-selected/40 transition-colors cursor-pointer text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-3.5 py-1 rounded bg-accent text-bg hover:bg-accent-hover transition-colors cursor-pointer text-xs font-semibold shadow-xs"
                >
                  Save Changes
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
