import React, { memo, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { unarchived } from '../context/todoState';
import { getMarkdownExcerpt } from '../utils/markdown';
import { Check, Plus, Trash2, MoreVertical, FileText, Copy, GripVertical, ChevronUp, ChevronDown } from 'lucide-react';

function closeSwipe(el) {
  const container = el?.closest?.('.swipe-reveal-container');
  if (container) container.scrollTo({ left: 0 });
}

function snapContentOnKeyboardFocus(e) {
  if (e.target.matches?.(':focus-visible')) {
    e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'start' });
  }
}

export const TodoItem = memo(function TodoItem({
  todo,
  index,
  isSelected,
  isDragging = false,
  isDragTarget = false,
  dragDy = 0,
  onStartDrag,
}) {
  const {
    setSelected,
    run,
    toggle,
    remove,
    move,
    openPrompt,
    openDescModal,
    openActionSheet,
    collapsedTodoIds,
    toggleCollapse,
    selectedTagId,
    setSelectedTagId,
    copyTodo,
    reorderMode,
    rankDeltas,
  } = useTodo();

  const subtasks = todo.subtasks || [];
  const shownTags = unarchived(todo.tags);
  const doneSubtasks = subtasks.filter((s) => s.done).length;
  const isAllSubtasksDone = subtasks.length > 0 && doneSubtasks === subtasks.length;
  const isCollapsed = collapsedTodoIds.has(todo.id);
  const rankDelta = rankDeltas?.[todo.id];
  const showDragReorder = Boolean(reorderMode && !todo.done);

  const handleToggleDone = useCallback(
    (e) => {
      e.stopPropagation();
      closeSwipe(e.currentTarget);
      setSelected(index);
      run(null, () => toggle(todo));
    },
    [index, setSelected, run, toggle, todo]
  );

  const handleDelete = useCallback(
    (e) => {
      e.stopPropagation();
      setSelected(index);
      run(null, () => remove(todo));
    },
    [index, setSelected, run, remove, todo]
  );

  const handleCopy = useCallback(
    (e) => {
      e.stopPropagation();
      closeSwipe(e.currentTarget);
      setSelected(index);
      copyTodo(todo, false);
    },
    [index, setSelected, copyTodo, todo]
  );

  const handleAddSubtask = useCallback(
    (e) => {
      e.stopPropagation();
      closeSwipe(e.currentTarget);
      setSelected(index);
      openPrompt('add-subtask', '', `New subtask for "${todo.title}"`, { kind: 'todo', todo });
    },
    [index, setSelected, openPrompt, todo]
  );

  const handleRowClick = useCallback(() => {
    setSelected(index);
    openActionSheet({ kind: 'todo', todo });
  }, [index, setSelected, openActionSheet, todo]);

  const handleToggleCollapse = useCallback(
    (e) => {
      e.stopPropagation();
      setSelected(index);
      toggleCollapse(todo.id);
    },
    [index, setSelected, toggleCollapse, todo.id]
  );

  return (
    <li
      data-reorder-todo-id={showDragReorder ? todo.id : undefined}
      style={
        isDragging && dragDy
          ? { transform: `translate3d(0, ${dragDy}px, 0)`, position: 'relative', zIndex: 20 }
          : undefined
      }
      className={`${
        showDragReorder ? 'overflow-visible' : 'swipe-reveal-container overflow-hidden'
      } rounded-lg border my-1 transition-colors ${
        isDragging
          ? 'border-accent bg-selected shadow-xl'
          : isDragTarget
          ? 'border-accent/60 bg-accent/10'
          : 'border-transparent bg-surface/40 hover:bg-surface/70'
      }`}
    >
      {/* Foreground Swipe Content */}
      <div
        onClick={showDragReorder ? undefined : handleRowClick}
        onFocus={showDragReorder ? undefined : snapContentOnKeyboardFocus}
        className={`swipe-reveal-content flex items-start gap-2.5 px-3 py-2.5 min-h-[52px] cursor-pointer transition-all border-l-3 ${
          isSelected
            ? 'bg-selected/80 border-accent text-fg shadow-xs'
            : 'border-transparent text-fg/90'
        }`}
      >
        {showDragReorder ? (
          <div
            role="button"
            tabIndex={0}
            aria-label={`Drag handle for ${todo.title}. Use arrow keys to reorder`}
            onPointerDown={(e) => onStartDrag?.(e, todo.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                run(null, () => move(todo, -1));
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                run(null, () => move(todo, 1));
              }
            }}
            className={`drag-handle w-10 h-10 flex items-center justify-center shrink-0 -ml-1 mt-0.5 rounded-lg text-accent hover:bg-selected/40 ${
              isDragging ? 'dragging bg-selected/60' : ''
            }`}
          >
            <GripVertical className="w-5 h-5" />
          </div>
        ) : (
          /* Checkbox touch target */
          <button
            type="button"
            onClick={handleToggleDone}
            aria-label={todo.done ? 'Mark open' : 'Mark done'}
            className="w-10 h-10 flex items-center justify-center shrink-0 -ml-1 mt-0.5 text-muted hover:text-accent active:scale-95 transition-all cursor-pointer"
          >
            <span
              className={`w-5 h-5 rounded flex items-center justify-center border font-mono text-xs transition-colors ${
                todo.done
                  ? 'bg-accent/20 border-accent text-accent font-bold'
                  : 'border-muted/60 hover:border-accent'
              }`}
            >
              {todo.done ? '✓' : ''}
            </span>
          </button>
        )}

        {/* Task Title & Details */}
        <div className="flex-1 min-w-0 pr-1.5 pt-1">
          <div
            className={`text-[15px] leading-snug break-words [overflow-wrap:anywhere] font-medium ${
              todo.done ? 'line-through text-done' : 'text-fg'
            }`}
          >
            {todo.title}
          </div>

          {/* Notes preview */}
          {todo.notes && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                openDescModal(todo, 'todo');
              }}
              className="inline-flex items-center gap-1.5 text-xs text-muted/80 hover:text-accent mt-1 leading-snug max-w-full font-mono cursor-pointer"
            >
              <FileText className="w-3 h-3 text-muted/60 shrink-0" />
              <span className="truncate">{getMarkdownExcerpt(todo.notes, 65)}</span>
            </div>
          )}

          {/* Metadata row: Subtask counter badge, Rank Delta & Tag Badges */}
          {(subtasks.length > 0 || (selectedTagId === 'all' && shownTags.length > 0) || rankDelta) && (
            <div className="flex items-center gap-1.5 flex-wrap mt-2">
              {/* Subtask collapse / done counter badge */}
              {!showDragReorder && subtasks.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleCollapse}
                  aria-label={isCollapsed ? `Expand ${subtasks.length} subtasks` : `Collapse ${subtasks.length} subtasks`}
                  className={`inline-flex items-center gap-1 min-h-7 px-2 py-0.5 rounded text-xs font-mono transition-colors border cursor-pointer active:scale-95 ${
                    isAllSubtasksDone
                      ? 'bg-success/15 border-success/35 text-success font-medium'
                      : isCollapsed
                      ? 'bg-selected/90 border-accent/40 text-fg font-medium'
                      : 'bg-selected/40 border-selected/70 text-muted hover:text-fg'
                  }`}
                >
                  <span className="text-[11px]">{isCollapsed ? '▸' : '▾'}</span>
                  <span>
                    [{doneSubtasks}/{subtasks.length}]
                  </span>
                  {isCollapsed && <span className="text-[10px] text-muted/75">collapsed</span>}
                </button>
              )}

              {/* Rank Delta Badge */}
              {(rankDelta === 'NEW' || (typeof rankDelta === 'number' && rankDelta !== 0)) && (
                <span
                  className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border tabular-nums ${
                    rankDelta === 'NEW'
                      ? 'bg-accent/15 border-accent/35 text-accent'
                      : rankDelta > 0
                      ? 'bg-success/15 border-success/35 text-success'
                      : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  }`}
                >
                  {rankDelta === 'NEW' ? 'NEW' : rankDelta > 0 ? `↑${rankDelta}` : `↓${Math.abs(rankDelta)}`}
                </span>
              )}

              {/* Tag Badges */}
              {selectedTagId === 'all' && (
                shownTags
                  .map((tag) => (
                  <span
                    key={`item-tag-${tag.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedTagId(tag.id);
                    }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-mono border cursor-pointer active:scale-95"
                    style={{
                      backgroundColor: `${tag.color || '#7aa2f7'}18`,
                      borderColor: `${tag.color || '#7aa2f7'}40`,
                      color: tag.color || '#7aa2f7',
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color || '#7aa2f7' }}
                    />
                    #{tag.name}
                  </span>
                ))
              )}
            </div>
          )}
        </div>

        {/* Right side controls: Reorder arrows or 3-dots actions menu */}
        {showDragReorder ? (
          <div className="flex items-center gap-0.5 shrink-0 self-start pt-0.5">
            <button
              type="button"
              onClick={() => run(null, () => move(todo, -1))}
              aria-label={`Move ${todo.title} up`}
              className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-accent active:scale-95 cursor-pointer"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => run(null, () => move(todo, 1))}
              aria-label={`Move ${todo.title} down`}
              className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-accent active:scale-95 cursor-pointer"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="shrink-0 self-start -mr-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelected(index);
                openActionSheet({ kind: 'todo', todo });
              }}
              aria-label="More actions"
              className="w-10 h-10 flex items-center justify-center rounded-lg text-muted hover:text-accent hover:bg-selected/30 active:scale-95 transition-all cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Swipe Revealed Action Strip */}
      {!showDragReorder && (
        <div role="group" aria-label="Todo actions" className="swipe-reveal-actions flex items-stretch">
        <button
          type="button"
          onClick={handleToggleDone}
          title={todo.done ? 'Mark open' : 'Mark done'}
          className="w-14 flex flex-col items-center justify-center bg-accent/20 hover:bg-accent/35 text-accent border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Check className="w-5 h-5" />
          <span className="text-[10px] font-mono mt-0.5">{todo.done ? 'Undo' : 'Done'}</span>
        </button>

        <button
          type="button"
          onClick={handleCopy}
          title="Copy todo"
          className="w-14 flex flex-col items-center justify-center bg-surface-card hover:bg-selected text-fg/90 hover:text-accent border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Copy className="w-5 h-5" />
          <span className="text-[10px] font-mono mt-0.5">Copy</span>
        </button>

        <button
          type="button"
          onClick={handleAddSubtask}
          title="Add subtask"
          className="w-14 flex flex-col items-center justify-center bg-surface-card hover:bg-selected text-fg/90 hover:text-accent border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          <span className="text-[10px] font-mono mt-0.5">Sub</span>
        </button>

        <button
          type="button"
          onClick={handleDelete}
          title="Delete todo"
          className="w-14 flex flex-col items-center justify-center bg-error/15 hover:bg-error/30 text-error border-l border-selected/60 transition-colors cursor-pointer"
        >
          <Trash2 className="w-5 h-5" />
          <span className="text-[10px] font-mono mt-0.5">Del</span>
        </button>
        </div>
      )}
    </li>
  );
});
