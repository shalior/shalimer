import React, { useState, useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';
import { findTag } from '../context/todoState';

export function PasteConfirmModal() {
  const {
    pasteModal,
    closePasteModal,
    createBatchTodos,
    createBatchSubtasks,
    selectedTagId,
    tags,
    run,
  } = useTodo();

  const [items, setItems] = useState([]);
  const confirmBtnRef = useRef(null);

  useEffect(() => {
    if (pasteModal.open) {
      setItems(pasteModal.items || []);
      requestAnimationFrame(() => {
        confirmBtnRef.current?.focus();
      });
    }
  }, [pasteModal.open, pasteModal.items]);

  const activeTag = selectedTagId !== 'all' ? findTag(tags, selectedTagId) : null;

  const handleRemoveItem = (index) => {
    setItems((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) {
        closePasteModal();
      }
      return next;
    });
  };

  const handleConfirm = async () => {
    if (items.length === 0) {
      closePasteModal();
      return;
    }
    const currentItems = [...items];
    const { targetKind, targetTodo, position } = pasteModal;
    closePasteModal();

    await run(null, async () => {
      if (targetKind === 'subtask' && targetTodo) {
        return createBatchSubtasks(targetTodo, currentItems);
      } else {
        return createBatchTodos(currentItems, {
          relativeTo: targetTodo,
          position,
        });
      }
    });
  };

  const actionRef = useRef({ handleConfirm, closePasteModal });
  actionRef.current = { handleConfirm, closePasteModal };

  useEffect(() => {
    if (!pasteModal.open) return;
    function onDocKeyDown(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        actionRef.current.handleConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        actionRef.current.closePasteModal();
      }
    }
    document.addEventListener('keydown', onDocKeyDown);
    return () => document.removeEventListener('keydown', onDocKeyDown);
  }, [pasteModal.open]);

  if (!pasteModal.open) return null;

  const isSubtask = pasteModal.targetKind === 'subtask';
  const count = items.length;

  return (
    <div
      id="paste-confirm-backdrop"
      className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 font-mono text-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) closePasteModal();
      }}
      role="presentation"
    >
      <div
        id="paste-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Confirm Multiline Paste"
        className="w-full max-w-lg bg-[#16161e] border border-selected/80 rounded-xl shadow-2xl flex flex-col overflow-hidden text-fg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header bar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-selected/60 bg-surface/80">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-accent" />
            <h2 className="m-0 text-xs font-semibold text-accent tracking-wide uppercase">
              Confirm Multiline Paste
            </h2>
            <span className="px-1.5 py-0.2 rounded bg-accent/20 text-accent font-semibold text-[10px] border border-accent/30">
              {count} {isSubtask ? (count === 1 ? 'subtask' : 'subtasks') : (count === 1 ? 'todo' : 'todos')}
            </span>
          </div>
          <span className="text-muted text-[11px] select-none">
            press <kbd className="px-1.5 py-0.5 rounded bg-selected text-accent font-semibold border border-selected">Esc</kbd> to cancel
          </span>
        </div>

        {/* Content body */}
        <div className="p-4 space-y-3">
          <div className="text-xs text-muted flex items-center justify-between">
            <span>
              {isSubtask && pasteModal.targetTodo ? (
                <>
                  Adding to <span className="text-accent font-semibold">"{pasteModal.targetTodo.title}"</span>:
                </>
              ) : activeTag ? (
                <>
                  Adding with tag <span className="text-accent font-semibold">#{activeTag.name}</span>:
                </>
              ) : (
                'Create the following items at once:'
              )}
            </span>
            <span className="text-[11px] text-muted/80">
              {count} {count === 1 ? 'item' : 'items'}
            </span>
          </div>

          {/* List preview of items */}
          <div
            id="paste-items-list"
            className="max-h-60 overflow-y-auto bg-[#1a1b26]/70 border border-selected/60 rounded-lg p-2 space-y-1.5 text-xs"
          >
            {items.map((item, idx) => (
              <div
                key={`paste-item-${idx}`}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-surface/80 border border-selected/40 hover:border-selected/80 transition-colors group"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-[10px] px-1 py-0.2 rounded bg-selected/80 text-muted font-mono shrink-0">
                    {idx + 1}
                  </span>
                  <span className="text-muted text-[11px] shrink-0 font-mono">[ ]</span>
                  <span className="truncate text-fg/90 font-mono">{item}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveItem(idx)}
                  className="text-muted hover:text-error opacity-60 hover:opacity-100 p-1 cursor-pointer transition-opacity text-xs"
                  title="Remove from batch"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-4 py-3 border-t border-selected/60 bg-surface/60 flex items-center justify-between text-xs select-none">
          <div className="text-muted text-[11px] flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-selected/80 border border-selected text-accent font-semibold text-[10px]">
                ↵
              </kbd>{' '}
              confirm
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-selected/80 border border-selected text-accent font-semibold text-[10px]">
                Esc
              </kbd>{' '}
              cancel
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="paste-cancel-btn"
              type="button"
              onClick={closePasteModal}
              className="px-3 py-1.5 rounded border border-selected text-muted hover:text-fg hover:bg-selected/40 font-mono text-xs cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              id="paste-confirm-btn"
              ref={confirmBtnRef}
              type="button"
              onClick={handleConfirm}
              className="px-3.5 py-1.5 rounded bg-accent text-[#1a1b26] font-semibold font-mono text-xs hover:bg-accent-hover cursor-pointer transition-colors shadow-xs"
            >
              Create {count} {count === 1 ? 'Item' : 'Items'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
