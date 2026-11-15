import React, { memo, useState, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { unarchived } from '../context/todoState';
import { getMarkdownExcerpt } from '../utils/markdown';
import { InlineEditInput } from './InlineEditInput';

export const TodoItem = memo(function TodoItem({ todo, index, isSelected }) {
  const {
    setSelected,
    run,
    toggle,
    edit,
    attachFiles,
    attachments,
    selectedTagId,
    setSelectedTagId,
    openDescModal,
    collapsedTodoIds,
    toggleCollapse,
    inlineEdit,
    startInlineEdit,
    stopInlineEdit,
    visualMode,
    toggleVisualTodo,
    rankDeltas,
    resolveId,
  } = useTodo();
  const [isDragOver, setIsDragOver] = useState(false);
  const isInlineEditing =
    inlineEdit?.kind === 'todo' &&
    (inlineEdit.id === todo.id || resolveId('todo', inlineEdit.id) === todo.id);

  const subtasks = todo.subtasks || [];
  const shownTags = unarchived(todo.tags);
  const doneSubtasks = subtasks.filter((s) => s.done).length;
  const isAllSubtasksDone = subtasks.length > 0 && doneSubtasks === subtasks.length;
  const isCollapsed = collapsedTodoIds.has(todo.id);
  const todoAtts = attachments[String(todo.id)] || [];
  const isVisualSelected = Boolean(visualMode?.active && visualMode.selectedIds?.has(todo.id));
  const rankDelta = rankDeltas?.[todo.id];

  const handleToggleCollapse = useCallback(
    (e) => {
      e.stopPropagation();
      setSelected(index);
      toggleCollapse(todo.id);
    },
    [index, setSelected, toggleCollapse, todo.id]
  );

  const handleBoxClick = useCallback(
    (e) => {
      e.stopPropagation();
      setSelected(index);
      run(null, () => toggle(todo));
    },
    [index, setSelected, run, toggle, todo]
  );

  const handleClick = useCallback(
    (e) => {
      setSelected(index);
      if (e?.shiftKey) {
        e.preventDefault();
        toggleVisualTodo(todo.id, { range: true });
      }
    },
    [index, setSelected, toggleVisualTodo, todo.id]
  );

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    async (e) => {
      e.preventDefault();
      setIsDragOver(false);
      const paths = Array.from(e.dataTransfer.files)
        .map((f) => f.path)
        .filter(Boolean);
      if (paths.length > 0) {
        await run(null, () => attachFiles(todo, paths));
      }
    },
    [todo, run, attachFiles]
  );

  const className = `item-todo group flex items-start gap-2.5 px-3 py-1.5 rounded-md cursor-default text-[14.5px] transition-all duration-75 border-l-2 ${
    isSelected ? 'selected bg-selected/90 text-fg border-accent shadow-xs' : 'border-transparent hover:bg-selected/30 text-fg/90'
  } ${isVisualSelected ? 'visual-selected ring-1 ring-accent/60 bg-accent/15' : ''} ${todo.done ? 'done' : ''} ${isDragOver ? 'drag-over' : ''}`;

  return (
    <li
      className={className}
      onClick={handleClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <span
        className={`box flex-none cursor-pointer font-mono select-none transition-colors ${
          todo.done ? 'text-accent font-semibold' : 'text-muted hover:text-accent font-medium'
        }`}
        onClick={handleBoxClick}
        title={todo.done ? 'Mark as open (x)' : 'Mark as done (x)'}
      >
        {todo.done ? '[x]' : '[ ]'}
      </span>
      <span
        className={`text flex-1 min-w-0 break-words ${
          todo.done ? 'line-through text-done' : 'text-fg'
        }`}
      >
        {isInlineEditing ? (
          <InlineEditInput
            initialValue={todo.title}
            onCommit={(val) => {
              stopInlineEdit();
              if (val && val !== todo.title) run(null, () => edit(todo, val));
            }}
            onCancel={stopInlineEdit}
            className="inline-edit-input w-full bg-selected/60 text-fg font-mono text-[14px] px-1.5 py-0.5 rounded border border-accent outline-none"
          />
        ) : (
          <span
            className="font-normal"
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelected(index);
              startInlineEdit('todo', todo.id);
            }}
            title="Double-click or press E to edit inline"
          >
            {todo.title}
          </span>
        )}
        {todo.notes && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              openDescModal(todo, 'todo');
            }}
            className="notes group/notes inline-flex items-center gap-1.5 text-xs text-muted/90 hover:text-accent mt-0.5 leading-snug break-words font-mono cursor-pointer transition-colors max-w-full"
            title="View description (press n or m)"
          >
            <span className="text-muted/60 select-none group-hover/notes:text-accent">//</span>
            <span className="truncate">{getMarkdownExcerpt(todo.notes, 85)}</span>
            <span className="text-[10px] text-muted/50 group-hover/notes:text-accent/80 font-mono px-1 py-0.2 rounded bg-selected/30 border border-selected/40 shrink-0">
              md
            </span>
          </div>
        )}
        {selectedTagId === 'all' && shownTags.length > 0 && (
          <div className="tags flex items-center gap-1.5 flex-wrap mt-1">
            {shownTags
              .map((tag) => (
              <span
                key={`tag-${tag.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedTagId(tag.id);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10.5px] font-mono cursor-pointer transition-opacity hover:opacity-80 border"
                style={{
                  backgroundColor: `${tag.color || '#7aa2f7'}18`,
                  borderColor: `${tag.color || '#7aa2f7'}40`,
                  color: tag.color || '#7aa2f7',
                }}
                title={`Filter by #${tag.name}`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: tag.color || '#7aa2f7' }}
                />
                #{tag.name}
              </span>
            ))}
          </div>
        )}
      </span>
      <div className="flex items-center gap-1.5 shrink-0 ml-auto self-baseline select-none">
        {(rankDelta === 'NEW' || (typeof rankDelta === 'number' && rankDelta !== 0)) && (
          <span
            className={`rank-delta text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded border tabular-nums ${
              rankDelta === 'NEW'
                ? 'bg-accent/15 border-accent/35 text-accent'
                : rankDelta > 0
                ? 'bg-success/15 border-success/35 text-success'
                : 'bg-[#e0af68]/15 border-[#e0af68]/35 text-[#e0af68]'
            }`}
            title={
              rankDelta === 'NEW'
                ? 'Newly prioritized'
                : rankDelta > 0
                ? `Moved up ${rankDelta}`
                : `Moved down ${Math.abs(rankDelta)}`
            }
          >
            {rankDelta === 'NEW' ? 'NEW' : rankDelta > 0 ? `↑${rankDelta}` : `↓${Math.abs(rankDelta)}`}
          </span>
        )}
        {todoAtts.length > 0 && subtasks.length === 0 ? (
          <div
            role="button"
            tabIndex={-1}
            onClick={handleToggleCollapse}
            className={`attachments-toggle inline-flex items-center gap-1 cursor-pointer select-none rounded py-0.5 px-1.5 text-[11px] font-mono transition-all duration-75 border ${
              isCollapsed
                ? 'bg-selected/60 border-accent/40 text-fg shadow-xs hover:border-accent hover:bg-selected/90'
                : 'text-accent/80 bg-selected/40 border-selected hover:border-accent/40'
            }`}
            title={isCollapsed ? 'Expand attachments (z)' : 'Collapse attachments (z)'}
          >
            <span
              className={`fold-indicator text-[10px] leading-none ${
                isCollapsed ? 'text-accent font-semibold' : 'text-muted/70'
              }`}
            >
              {isCollapsed ? '▸' : '▾'}
            </span>
            <span>📎 {todoAtts.length}</span>
            {isCollapsed && (
              <span className="text-[10px] text-muted/80 tracking-tight">
                collapsed
              </span>
            )}
          </div>
        ) : todoAtts.length > 0 ? (
          <span
            className="text-[11px] font-mono text-accent/80 bg-selected/40 border border-selected px-1 py-0.2 rounded"
            title={`${todoAtts.length} attachment(s)`}
          >
            📎 {todoAtts.length}
          </span>
        ) : null}
        {subtasks.length > 0 && (
          <div
            role="button"
            tabIndex={-1}
            onClick={handleToggleCollapse}
            className={`subtasks-toggle group/subtasks inline-flex items-center gap-1 cursor-pointer select-none rounded py-0.5 px-1.5 transition-all duration-75 ${
              isCollapsed
                ? 'bg-selected/60 border border-accent/40 text-fg shadow-xs hover:border-accent hover:bg-selected/90'
                : 'border border-transparent hover:border-selected/80 hover:bg-selected/30 text-muted'
            }`}
            title={isCollapsed ? 'Expand subtasks (z)' : 'Collapse subtasks (z)'}
          >
            <span
              className={`fold-indicator text-[10px] font-mono leading-none transition-colors ${
                isCollapsed
                  ? 'text-accent font-semibold'
                  : 'text-muted/70 group-hover/subtasks:text-accent'
              }`}
            >
              {isCollapsed ? '▸' : '▾'}
            </span>
            <span
              className={`badge text-[11px] font-mono shrink-0 px-1.5 py-0.2 rounded border transition-colors ${
                isAllSubtasksDone
                  ? 'bg-success/15 border-success/30 text-success font-semibold'
                  : isCollapsed
                  ? 'bg-selected/90 border-accent/30 text-fg font-medium'
                  : 'bg-selected/50 border-muted/30 text-muted group-hover/subtasks:border-muted/50'
              }`}
            >
              [{doneSubtasks}/{subtasks.length}]
            </span>
            {isCollapsed && (
              <span className="text-[10px] font-mono text-muted/80 group-hover/subtasks:text-accent/90 tracking-tight">
                collapsed
              </span>
            )}
          </div>
        )}
      </div>
    </li>
  );
});
