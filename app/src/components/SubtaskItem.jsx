import React, { memo, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { getMarkdownExcerpt } from '../utils/markdown';
import { InlineEditInput } from './InlineEditInput';

export const SubtaskItem = memo(function SubtaskItem({ subtask, isLast, index, isSelected }) {
  const {
    setSelected,
    run,
    toggleSubtask,
    editSubtask,
    openDescModal,
    toggleCollapse,
    inlineEdit,
    startInlineEdit,
    stopInlineEdit,
    resolveId,
  } = useTodo();
  const isInlineEditing =
    inlineEdit?.kind === 'subtask' &&
    (inlineEdit.id === subtask.id || resolveId('subtask', inlineEdit.id) === subtask.id);

  const handleTreeClick = useCallback(
    (e) => {
      e.stopPropagation();
      toggleCollapse(subtask.todo_id);
    },
    [subtask.todo_id, toggleCollapse]
  );

  const handleBoxClick = useCallback(
    (e) => {
      e.stopPropagation();
      setSelected(index);
      run(null, () => toggleSubtask(subtask));
    },
    [index, setSelected, run, toggleSubtask, subtask]
  );

  const handleClick = useCallback(() => {
    setSelected(index);
  }, [index, setSelected]);

  const className = `item-subtask group flex items-start gap-2.5 pl-6 pr-3 py-1 rounded-md cursor-default text-sm transition-all duration-75 border-l-2 ${
    isSelected ? 'selected bg-selected/80 text-fg border-accent/80' : 'border-transparent hover:bg-selected/20 text-fg/80'
  } ${subtask.done ? 'done' : ''}`;

  return (
    <li className={className} onClick={handleClick}>
      <span
        onClick={handleTreeClick}
        className="tree-symbol text-muted/70 hover:text-accent font-mono shrink-0 select-none text-xs mt-0.5 cursor-pointer transition-colors"
        title="Collapse subtasks (z)"
      >
        {isLast ? '└─' : '├─'}
      </span>
      <span
        className={`box flex-none cursor-pointer font-mono select-none transition-colors ${
          subtask.done ? 'text-accent font-semibold' : 'text-muted hover:text-accent font-medium'
        }`}
        onClick={handleBoxClick}
        title={subtask.done ? 'Mark as open (x)' : 'Mark as done (x)'}
      >
        {subtask.done ? '[x]' : '[ ]'}
      </span>
      <span
        className={`text flex-1 min-w-0 break-words ${
          subtask.done ? 'line-through text-done' : 'text-fg'
        }`}
      >
        {isInlineEditing ? (
          <InlineEditInput
            initialValue={subtask.title}
            onCommit={(val) => {
              stopInlineEdit();
              if (val && val !== subtask.title) run(null, () => editSubtask(subtask, val));
            }}
            onCancel={stopInlineEdit}
            className="inline-edit-input w-full bg-selected/60 text-fg font-mono text-[13.5px] px-1.5 py-0.5 rounded border border-accent outline-none"
          />
        ) : (
          <span
            className="font-normal"
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelected(index);
              startInlineEdit('subtask', subtask.id);
            }}
            title="Double-click or press E to edit inline"
          >
            {subtask.title}
          </span>
        )}
        {subtask.notes && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              openDescModal(subtask, 'subtask');
            }}
            className="notes group/notes inline-flex items-center gap-1.5 text-xs text-muted/90 hover:text-accent mt-0.5 leading-snug break-words font-mono cursor-pointer transition-colors max-w-full"
            title="View description (press n or m)"
          >
            <span className="text-muted/60 select-none group-hover/notes:text-accent">//</span>
            <span className="truncate">{getMarkdownExcerpt(subtask.notes, 75)}</span>
            <span className="text-[10px] text-muted/50 group-hover/notes:text-accent/80 font-mono px-1 py-0.2 rounded bg-selected/30 border border-selected/40 shrink-0">
              md
            </span>
          </div>
        )}
      </span>
    </li>
  );
});
