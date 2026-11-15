import React from 'react';
import { useTodo } from '../context/TodoContext';
import { X, Check, ClipboardCopy } from 'lucide-react';

export function PasteConfirmModal() {
  const { pasteModal, closePasteModal, createBatchTodos, createBatchSubtasks, run } = useTodo();
  if (!pasteModal.open || !pasteModal.items?.length) return null;

  const isSubtask = pasteModal.targetKind === 'subtask';
  const targetTodo = pasteModal.targetTodo;

  const handleConfirm = () => {
    const items = pasteModal.items;
    closePasteModal();

    run(null, () => {
      if (isSubtask && targetTodo) {
        return createBatchSubtasks(targetTodo, items);
      }
      return createBatchTodos(items);
    });
  };

  return (
    <div
      onClick={closePasteModal}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-surface border border-selected/80 rounded-2xl p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
      >
        <div className="flex items-center justify-between pb-2 border-b border-selected/40">
          <div className="flex items-center gap-2">
            <ClipboardCopy className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold text-fg font-mono uppercase tracking-wider">
              Paste {pasteModal.items.length} {isSubtask ? 'Subtasks' : 'Tasks'}?
            </h2>
          </div>
          <button
            type="button"
            onClick={closePasteModal}
            className="p-1 rounded-lg text-muted hover:text-fg hover:bg-selected/40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-muted font-mono">
          You are about to batch-create the following items:
        </p>

        <div className="flex-1 overflow-y-auto max-h-48 space-y-1.5 p-2 bg-surface-card/60 rounded-xl border border-selected/40 text-xs font-mono">
          {pasteModal.items.map((it, idx) => (
            <div key={idx} className="flex items-center gap-2 text-fg/90 truncate">
              <span className="text-accent">•</span>
              <span className="truncate">{it}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-selected/40">
          <button
            type="button"
            onClick={closePasteModal}
            className="px-4 py-2 rounded-xl text-xs font-mono text-muted hover:text-fg cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-[#1a1b26] font-semibold text-xs font-mono shadow-md cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Create All</span>
          </button>
        </div>
      </div>
    </div>
  );
}
