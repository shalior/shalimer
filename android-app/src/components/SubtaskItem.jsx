import React, { memo, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { getMarkdownExcerpt } from '../utils/markdown';
import { Check, Trash2, CornerDownRight, MoreVertical, Copy } from 'lucide-react';

function closeSwipe(el) {
  const container = el?.closest?.('.swipe-reveal-container');
  if (container) container.scrollTo({ left: 0 });
}

function snapContentOnKeyboardFocus(e) {
  if (e.target.matches?.(':focus-visible')) {
    e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'start' });
  }
}

export const SubtaskItem = memo(function SubtaskItem({ subtask, index, isSelected }) {
  const {
    setSelected,
    run,
    toggleSubtask,
    removeSubtask,
    openActionSheet,
    copySubtask,
  } = useTodo();

  const handleToggle = useCallback(
    (e) => {
      e.stopPropagation();
      closeSwipe(e.currentTarget);
      setSelected(index);
      run(null, () => toggleSubtask(subtask));
    },
    [index, setSelected, run, toggleSubtask, subtask]
  );

  const handleDelete = useCallback(
    (e) => {
      e.stopPropagation();
      setSelected(index);
      run(null, () => removeSubtask(subtask));
    },
    [index, setSelected, run, removeSubtask, subtask]
  );

  const handleCopy = useCallback(
    (e) => {
      e.stopPropagation();
      closeSwipe(e.currentTarget);
      setSelected(index);
      copySubtask(subtask);
    },
    [index, setSelected, copySubtask, subtask]
  );

  const handleRowClick = useCallback(() => {
    setSelected(index);
    openActionSheet({ kind: 'subtask', subtask });
  }, [index, setSelected, openActionSheet, subtask]);

  return (
    <li className="swipe-reveal-container rounded-md border border-transparent overflow-hidden my-0.5 ml-6 bg-surface/25 hover:bg-surface/50 transition-colors">
      <div
        onClick={handleRowClick}
        onFocus={snapContentOnKeyboardFocus}
        className={`swipe-reveal-content flex items-start gap-2 pl-2 pr-2.5 py-2 min-h-12 cursor-pointer transition-all border-l-2 ${
          isSelected
            ? 'bg-selected/70 border-accent text-fg shadow-xs'
            : 'border-transparent text-fg/80'
        }`}
      >
        <CornerDownRight className="w-3.5 h-3.5 text-muted/50 shrink-0 mt-2 -mr-0.5" />

        {/* Checkbox touch target */}
        <button
          type="button"
          onClick={handleToggle}
          aria-label={subtask.done ? 'Mark open' : 'Mark done'}
          className="w-8 h-8 flex items-center justify-center shrink-0 mt-0.5 text-muted hover:text-accent active:scale-95 transition-all cursor-pointer"
        >
          <span
            className={`w-4 h-4 rounded flex items-center justify-center border text-[10px] font-mono transition-colors ${
              subtask.done
                ? 'bg-accent/20 border-accent text-accent font-bold'
                : 'border-muted/50 hover:border-accent'
            }`}
          >
            {subtask.done ? '✓' : ''}
          </span>
        </button>

        <div className="flex-1 min-w-0 pr-1.5 pt-0.5">
          <div
            className={`text-[14px] leading-snug break-words [overflow-wrap:anywhere] ${
              subtask.done ? 'line-through text-done' : 'text-fg/90'
            }`}
          >
            {subtask.title}
          </div>
          {subtask.notes && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelected(index);
                openDescModal(subtask, 'subtask');
              }}
              className="flex items-center gap-1.5 text-xs text-muted/90 hover:text-accent mt-1 leading-snug font-mono max-w-full text-left cursor-pointer"
            >
              <span className="text-muted/60 select-none">//</span>
              <span className="truncate">{getMarkdownExcerpt(subtask.notes, 70)}</span>
              <span className="text-[9px] text-muted/70 px-1 py-0.2 rounded bg-selected/30 border border-selected/40 shrink-0">
                md
              </span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelected(index);
            openActionSheet({ kind: 'subtask', subtask });
          }}
          aria-label="Subtask actions"
          className="w-8 h-8 -mr-1 flex items-center justify-center rounded-lg text-muted/60 hover:text-accent hover:bg-selected/30 active:scale-95 transition-all shrink-0 self-start mt-0.5 cursor-pointer"
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      </div>

      <div role="group" aria-label="Subtask actions" className="swipe-reveal-actions flex items-stretch">
        <button
          type="button"
          onClick={handleToggle}
          title={subtask.done ? 'Mark open' : 'Mark done'}
          className="w-13 flex flex-col items-center justify-center bg-accent/20 hover:bg-accent/35 text-accent border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span className="text-[9px] font-mono mt-0.5">{subtask.done ? 'Undo' : 'Done'}</span>
        </button>

        <button
          type="button"
          onClick={handleCopy}
          title="Copy subtask"
          className="w-13 flex flex-col items-center justify-center bg-surface-card hover:bg-selected text-fg/90 hover:text-accent border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Copy className="w-4 h-4" />
          <span className="text-[9px] font-mono mt-0.5">Copy</span>
        </button>

        <button
          type="button"
          onClick={handleDelete}
          title="Delete subtask"
          className="w-13 flex flex-col items-center justify-center bg-error/15 hover:bg-error/30 text-error border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
          <span className="text-[9px] font-mono mt-0.5">Del</span>
        </button>
      </div>
    </li>
  );
});
