import React, { useRef, useEffect, useState } from 'react';
import { useTodo } from '../context/TodoContext';
import { parseMultilineTodos, parseInlineTags } from '../utils/markdown';
import { Check, X } from 'lucide-react';

export function PromptModal() {
  const {
    mode,
    promptState,
    closePrompt,
    setFilter,
    openPasteModal,
    current,
    run,
    add,
    edit,
    addSubtask,
    editSubtask,
  } = useTodo();

  const isVisible = mode !== 'normal';
  const [value, setValue] = useState(promptState.value);
  const inputRef = useRef(null);

  useEffect(() => {
    setValue(promptState.value);
  }, [promptState.value, mode]);

  useEffect(() => {
    if (isVisible) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isVisible]);

  if (!isVisible) return null;

  const handleSubmit = (e) => {
    e?.preventDefault();
    const val = value.trim();
    const currentMode = mode;
    const targetItem = promptState.target || current;
    closePrompt();

    if (!val && currentMode !== 'filter') return;

    if (currentMode === 'add' || currentMode === 'add-below' || currentMode === 'add-above') {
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
    } else if (currentMode === 'edit' && targetItem?.kind === 'todo') {
      run(null, () => edit(targetItem.todo, val));
    } else if (currentMode === 'add-subtask' && targetItem) {
      run(null, () => addSubtask(targetItem.todo, val));
    } else if (currentMode === 'edit-subtask' && targetItem?.kind === 'subtask') {
      run(null, () => editSubtask(targetItem.subtask, val));
    } else if (currentMode === 'filter') {
      setFilter(val);
    }
  };

  const handlePaste = (e) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    const items = parseMultilineTodos(text);
    if (items.length > 1) {
      const currentMode = mode;
      const targetItem = promptState.target || current;
      if (['add', 'add-below', 'add-above', 'add-subtask'].includes(currentMode)) {
        e.preventDefault();
        closePrompt();
        openPasteModal({
          items,
          targetKind: currentMode === 'add-subtask' ? 'subtask' : 'todo',
          targetTodo: targetItem?.todo || null,
          position: currentMode === 'add-below' ? 'below' : currentMode === 'add-above' ? 'above' : null,
        });
      }
    }
  };

  const badgeLabels = {
    add: { label: 'NEW TODO', color: 'bg-accent text-[#1a1b26]' },
    'add-below': { label: 'ADD BELOW', color: 'bg-accent text-[#1a1b26]' },
    'add-above': { label: 'ADD ABOVE', color: 'bg-accent text-[#1a1b26]' },
    'add-subtask': { label: 'NEW SUBTASK', color: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' },
    edit: { label: 'EDIT TODO', color: 'bg-purple-500/20 text-purple-300 border border-purple-500/40' },
    'edit-subtask': { label: 'EDIT SUBTASK', color: 'bg-purple-500/20 text-purple-300 border border-purple-500/40' },
    filter: { label: 'SEARCH / FILTER', color: 'bg-amber-500/20 text-amber-300 border border-amber-500/40' },
  }[mode] || { label: mode.toUpperCase(), color: 'bg-accent text-[#1a1b26]' };

  return (
    <div
      onClick={closePrompt}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-100"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-surface border border-accent/40 rounded-2xl p-4 shadow-2xl space-y-3 animate-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between">
          <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold tracking-wider ${badgeLabels.color}`}>
            {badgeLabels.label}
          </span>
          <button
            type="button"
            onClick={closePrompt}
            className="text-muted hover:text-fg p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            ref={inputRef}
            type="text"
            value={value}
            placeholder={promptState.placeholder || 'Enter title…'}
            onChange={(e) => {
              setValue(e.target.value);
              if (mode === 'filter') setFilter(e.target.value);
            }}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape') closePrompt();
            }}
            className="w-full bg-selected/30 text-fg text-base font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
          />

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closePrompt}
              className="px-4 py-2 rounded-xl text-xs font-mono text-muted hover:text-fg hover:bg-selected/40 transition-colors cursor-pointer"
            >
              Cancel (Esc)
            </button>

            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-[#1a1b26] font-semibold text-xs font-mono shadow-md active:scale-95 transition-all cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{mode === 'filter' ? 'Apply' : 'Save (Enter)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
