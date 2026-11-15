import React, { useRef, useEffect, useState } from 'react';
import { useTodo } from '../context/TodoContext';
import { parseMultilineTodos, parseInlineTags } from '../utils/markdown';

export function Footer() {
  const {
    mode,
    promptState,
    status,
    pendingCount,
    setFilter,
    setSelected,
    closePrompt,
    openPasteModal,
    current,
    visualMode,
    visualTodos,
    run,
    add,
    edit,
    addSubtask,
    editSubtask,
  } = useTodo();

  const promptInputRef = useRef(null);
  const [inputValue, setInputValue] = useState(promptState.value);

  useEffect(() => {
    setInputValue(promptState.value);
  }, [promptState.value, mode]);

  useEffect(() => {
    if (mode !== 'normal') {
      promptInputRef.current?.focus();
    } else {
      promptInputRef.current?.blur();
    }
  }, [mode]);

  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputValue(val);
    if (mode === 'filter') {
      setFilter(val);
      setSelected(0);
    }
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (mode === 'filter') {
        setFilter('');
      }
      closePrompt();
      e.preventDefault();
      e.stopPropagation();
    } else if (e.key === 'Enter') {
      const val = (promptInputRef.current ? promptInputRef.current.value : inputValue).trim();
      const currentMode = mode;
      const targetItem = promptState.target || current;
      closePrompt();

      if ((currentMode === 'add' || currentMode === 'add-below' || currentMode === 'add-above') && val) {
        const parsed = parseInlineTags(val);
        const addOpts = {
          ...(currentMode === 'add-below' ? { relativeTo: targetItem?.todo, position: 'below' } : {}),
          ...(currentMode === 'add-above' ? { relativeTo: targetItem?.todo, position: 'above' } : {}),
          ...(parsed.tags.length > 0 ? { tags: parsed.tags } : {}),
        };
        run(null, async () => {
          await add(parsed.title, addOpts);
          if (parsed.tags.length > 0) {
            return `Added with ${parsed.tags.map((t) => `#${t}`).join(' ')}`;
          }
        });
      } else if (currentMode === 'edit' && val && targetItem?.kind === 'todo') {
        run(null, () => edit(targetItem.todo, val));
      } else if (currentMode === 'add-subtask' && val && targetItem) {
        run(null, () => addSubtask(targetItem.todo, val));
      } else if (currentMode === 'edit-subtask' && val && targetItem?.kind === 'subtask') {
        run(null, () => editSubtask(targetItem.subtask, val));
      }
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handlePaste = (e) => {
    const text = e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
    const items = parseMultilineTodos(text);
    if (items.length > 1) {
      const currentMode = mode;
      const targetItem = promptState.target || current;
      if (['add', 'add-below', 'add-above', 'add-subtask'].includes(currentMode)) {
        e.preventDefault();
        e.stopPropagation();
        closePrompt();

        const isSubtask = currentMode === 'add-subtask';
        openPasteModal({
          items,
          targetKind: isSubtask ? 'subtask' : 'todo',
          targetTodo: targetItem?.todo || null,
          position: currentMode === 'add-below' ? 'below' : currentMode === 'add-above' ? 'above' : null,
        });
      }
    }
  };

  const isPromptVisible = mode !== 'normal';
  const isVisualActive = !isPromptVisible && Boolean(visualMode?.active);
  const targetRow = promptState.target || current;
  const promptTargetTitle =
    mode === 'edit-subtask'
      ? targetRow?.subtask?.title
      : mode === 'edit' || mode === 'add-subtask'
        ? targetRow?.todo?.title
        : '';
  const isBusy = pendingCount > 0 || Boolean(status.text && /…$/.test(status.text));

  const modeBadge = {
    add: { label: 'ADD', bg: 'bg-accent text-bg' },
    'add-below': { label: 'ADD BELOW', bg: 'bg-accent text-bg' },
    'add-above': { label: 'ADD ABOVE', bg: 'bg-accent text-bg' },
    'add-subtask': { label: 'SUBTASK', bg: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' },
    edit: { label: 'EDIT', bg: 'bg-purple-500/20 text-purple-300 border border-purple-500/40' },
    'edit-subtask': { label: 'EDIT SUB', bg: 'bg-purple-500/20 text-purple-300 border border-purple-500/40' },
    filter: { label: 'FILTER', bg: 'bg-amber-500/20 text-amber-300 border border-amber-500/40' },
  }[mode] || { label: mode.toUpperCase(), bg: 'bg-accent text-bg' };

  return (
    <footer className="footer flex items-center justify-between gap-3 px-5 pt-2.5 pb-3 text-muted min-h-[48px] border-t border-selected/40 text-sm font-mono select-none bg-surface/30">
      <div className="flex items-center gap-2.5 flex-1 min-w-0">
        <span
          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider shrink-0 transition-colors ${
            isPromptVisible
              ? modeBadge.bg
              : isVisualActive
              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
              : 'bg-selected/70 text-muted border border-selected/90'
          }`}
        >
          {isPromptVisible ? modeBadge.label : isVisualActive ? `VISUAL (${visualTodos.length})` : 'NORMAL'}
        </span>

        {isPromptVisible && promptTargetTitle && (
          <span
            className="hidden sm:inline-block max-w-[160px] truncate text-[11px] font-mono text-muted/85 bg-selected/40 border border-selected/60 px-1.5 py-0.5 rounded shrink-0"
            title={promptTargetTitle}
          >
            → {promptTargetTitle}
          </span>
        )}

        {isPromptVisible && (
          <span className="text-accent font-bold font-mono select-none">
            {mode === 'filter' ? '/' : '>'}
          </span>
        )}

        <input
          id="prompt"
          ref={promptInputRef}
          hidden={!isPromptVisible}
          autoComplete="off"
          spellCheck="true"
          placeholder={promptState.placeholder}
          value={inputValue}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          className="flex-1 bg-transparent text-fg border-0 outline-none py-0.5 font-mono placeholder:text-muted/50 text-sm focus:ring-0 focus:outline-none"
        />

        <span
          id="status"
          hidden={isPromptVisible}
          className={`truncate font-mono text-xs flex items-center gap-1.5 ${
            status.isError ? 'error text-error font-medium' : 'text-muted'
          }`}
        >
          {(isBusy || status.text) &&
            (isBusy ? (
              <span
                className="spinner-ring shrink-0"
                aria-hidden="true"
                title={pendingCount > 0 ? `${pendingCount} syncing…` : 'Working…'}
              />
            ) : (
              <span className={`text-[10px] ${status.isError ? 'text-error' : 'text-accent'}`}>●</span>
            ))}
          {status.text || (isBusy ? <span>Syncing…</span> : <span className="opacity-50">Ready</span>)}
        </span>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted font-mono select-none shrink-0">
        {isPromptVisible ? (
          <span className="hidden sm:inline-block text-[11px] text-muted/70 font-mono select-none">
            Enter ↵ · Esc ✕
          </span>
        ) : isVisualActive ? (
          <span className="hidden sm:inline-block text-[11px] text-accent/90 font-mono select-none">
            x done · t tag · y copy · dd del · Esc
          </span>
        ) : (
          <>
            <span className="hint flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-selected/80 border border-selected text-accent font-semibold text-[11px]">?</kbd> keys
            </span>
            <span className="opacity-30">·</span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-selected/80 border border-selected text-accent font-semibold text-[11px]">c</kbd> config
            </span>
          </>
        )}
      </div>
    </footer>
  );
}
