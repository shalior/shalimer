import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';
import { renderMarkdown, toggleMarkdownChecklist, formatRelativeTime } from '../utils/markdown';
import { X, Check, Edit2, Eye, FileText, Copy } from 'lucide-react';

export function DescriptionModal() {
  const {
    descModal,
    closeDescModal,
    todos,
    resolveId,
    updateTodoNotes,
    updateSubtaskNotes,
    run,
    copyNotes,
  } = useTodo();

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
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (descModal.open && liveItem) {
      setDraft(liveItem.notes || '');
      setMode(descModal.mode || (liveItem.notes ? 'view' : 'edit'));
      setCopied(false);
    }
  }, [descModal.open, descModal.mode, liveItem?.id]);

  useEffect(() => {
    if (descModal.open && liveItem && mode === 'view') {
      setDraft(liveItem.notes || '');
    }
  }, [descModal.open, liveItem?.notes, mode]);

  useEffect(() => {
    if (descModal.open && mode === 'edit') {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [descModal.open, mode]);

  if (!descModal.open || !liveItem) return null;

  const hasCopyableNotes = draft.trim().length > 0;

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

  const handleCopy = async () => {
    if (!hasCopyableNotes) return;
    const ok = await copyNotes(draft, { silent: true });
    if (!ok) return;
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopied(true);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
  };

  const handleSave = async () => {
    if (!liveItem) return;
    const trimmed = draft.trim();
    const newNotes = trimmed.length > 0 ? trimmed : null;

    await run(null, async () => {
      if (descModal.kind === 'todo') {
        await updateTodoNotes(liveItem, newNotes);
      } else {
        await updateSubtaskNotes(liveItem, newNotes);
      }
    });

    setMode('view');
  };

  return (
    <div
      onClick={closeDescModal}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-surface border border-selected/80 rounded-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-selected/40 bg-surface/50 gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <FileText className="w-4 h-4 text-accent shrink-0" />
            <h3 className="text-sm font-semibold truncate text-fg font-mono">
              {liveItem.title}
            </h3>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasCopyableNotes && (
              <button
                type="button"
                onClick={handleCopy}
                title="Copy notes"
                className={`inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-xs font-mono border transition-colors active:scale-95 cursor-pointer ${
                  copied
                    ? 'bg-success/15 border-success/40 text-success'
                    : 'bg-selected/40 border-selected/60 text-muted hover:text-fg hover:border-accent/60'
                }`}
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-success shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="inline-grid text-left">
                  <span aria-hidden={copied} className={`col-start-1 row-start-1 ${copied ? 'invisible' : ''}`}>
                    Copy
                  </span>
                  <span aria-hidden={!copied} className={`col-start-1 row-start-1 ${copied ? '' : 'invisible'}`}>
                    Copied
                  </span>
                </span>
              </button>
            )}

            {/* View / Edit Mode Toggle */}
            <button
              type="button"
              onClick={() => setMode(mode === 'view' ? 'edit' : 'view')}
              className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg bg-selected/40 text-xs font-mono text-muted hover:text-fg hover:border-accent/60 border border-selected/60 active:scale-95 transition-colors cursor-pointer"
            >
              {mode === 'view' ? <Edit2 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{mode === 'view' ? 'Edit' : 'View'}</span>
            </button>

            <button
              type="button"
              onClick={closeDescModal}
              aria-label="Close notes"
              className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-fg hover:bg-selected/40 active:scale-95 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Metadata bar */}
        {(createdRel || updatedRel || completedRel) && (
          <div className="px-4 py-1.5 border-b border-selected/40 bg-surface/40 text-[11px] font-mono text-muted flex items-center gap-2.5 flex-wrap">
            {createdRel && <span>Created {createdRel}</span>}
            {updatedRel && <span>· Updated {updatedRel}</span>}
            {completedRel && <span className="text-success/80">· Done {completedRel}</span>}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {mode === 'view' ? (
            liveItem.notes?.trim() ? (
              <div
                onClick={handleMarkdownClick}
                className="markdown-body text-fg/90 select-text"
                dangerouslySetInnerHTML={{
                  __html: renderMarkdown(liveItem.notes, { interactiveCheckboxes: true }),
                }}
              />
            ) : (
              <div className="text-center py-8 text-muted font-mono text-xs">
                No notes yet. Tap Edit to write Markdown notes.
              </div>
            )
          ) : (
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (copied) setCopied(false);
              }}
              placeholder="Add Markdown notes, checklists, links, or code snippets…"
              className="w-full h-64 bg-selected/20 text-fg p-3 rounded-xl border border-selected/60 focus:border-accent outline-none font-mono text-xs leading-relaxed resize-none"
            />
          )}
        </div>

        {/* Footer */}
        {mode === 'edit' && (
          <div className="flex items-center justify-between px-4 py-2.5 border-t border-selected/40 bg-surface/50">
            <span className="text-[11px] font-mono text-muted">
              {draft.length} characters
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(liveItem.notes || '');
                  setMode('view');
                }}
                className="min-h-9 px-3 py-1.5 rounded-xl text-xs font-mono text-muted hover:text-fg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 min-h-9 px-3.5 py-1.5 rounded-xl bg-accent text-bg font-semibold text-xs font-mono shadow-md cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save notes</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
