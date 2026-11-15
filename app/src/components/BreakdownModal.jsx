import React, { useState, useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';

export function BreakdownModal() {
  const {
    breakdownModal,
    closeBreakdownModal,
    openBreakdownModal,
    createBatchSubtasks,
    run,
  } = useTodo();

  const { open, todo, steps, loading, error } = breakdownModal;
  const [items, setItems] = useState([]);
  const [extraStep, setExtraStep] = useState('');
  const confirmBtnRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement;
      setItems((steps || []).map((title, idx) => ({ key: `s-${idx}-${Date.now()}`, title, checked: true })));
      setExtraStep('');
    } else if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
      previousFocusRef.current.focus?.();
      previousFocusRef.current = null;
    }
  }, [open, steps]);

  useEffect(() => {
    if (open && !loading && items.length > 0) {
      setTimeout(() => confirmBtnRef.current?.focus(), 30);
    }
  }, [open, loading, items.length]);

  const selectedTitles = items.filter((it) => it.checked && it.title.trim()).map((it) => it.title.trim());

  const handleConfirm = async () => {
    if (!todo || selectedTitles.length === 0) return;
    const targetTodo = todo;
    const titles = [...selectedTitles];
    closeBreakdownModal();
    await run(null, () => createBatchSubtasks(targetTodo, titles));
  };

  useEffect(() => {
    if (!open) return;
    function onKey(e) {
      if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeBreakdownModal();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        handleConfirm();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, selectedTitles, todo]);

  if (!open || !todo) return null;

  const toggleItem = (key) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, checked: !it.checked } : it)));
  };

  const updateItemTitle = (key, title) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, title } : it)));
  };

  const addExtraStep = (e) => {
    e.preventDefault();
    const trimmed = extraStep.trim();
    if (!trimmed) return;
    setItems((prev) => [...prev, { key: `extra-${Date.now()}`, title: trimmed, checked: true }]);
    setExtraStep('');
  };

  return (
    <div
      id="breakdown-modal-backdrop"
      className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50 font-mono"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeBreakdownModal();
      }}
    >
      <div
        id="breakdown-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="breakdown-title"
        className="w-full max-w-lg bg-surface border border-selected/80 rounded-lg shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-fg"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-selected/60 bg-bg/60">
          <div className="min-w-0 pr-3">
            <div className="text-[11px] text-accent font-semibold uppercase tracking-wider">
              AI Task Breakdown
            </div>
            <h2 id="breakdown-title" className="m-0 text-sm font-medium text-fg truncate" title={todo.title}>
              {todo.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeBreakdownModal}
            aria-label="Close breakdown modal"
            className="p-1 rounded text-muted hover:text-fg hover:bg-selected/50 cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-xs text-muted">
              <span className="spinner-ring" aria-hidden="true" />
              <span>Breaking task down into actionable steps…</span>
            </div>
          ) : (
            <>
              {error && (
                <div className="p-2.5 rounded border border-error/60 bg-error/15 text-error text-xs flex items-center justify-between gap-2">
                  <span className="break-words">{error}</span>
                  <button
                    type="button"
                    onClick={() => openBreakdownModal(todo)}
                    className="px-2 py-0.5 rounded bg-error/25 hover:bg-error/40 text-error font-semibold shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {items.length > 0 && (
                <div className="space-y-1.5">
                  {items.map((it) => (
                    <div
                      key={it.key}
                      className="flex items-center gap-2 p-1.5 rounded bg-bg/70 border border-selected/50 focus-within:border-accent"
                    >
                      <input
                        type="checkbox"
                        checked={it.checked}
                        onChange={() => toggleItem(it.key)}
                        aria-label={`Include step: ${it.title}`}
                        className="accent-accent w-4 h-4 cursor-pointer shrink-0"
                      />
                      <input
                        type="text"
                        value={it.title}
                        onChange={(e) => updateItemTitle(it.key, e.target.value)}
                        className="flex-1 bg-transparent text-fg text-xs font-mono border-0 outline-none py-0.5"
                      />
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={addExtraStep} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={extraStep}
                  onChange={(e) => setExtraStep(e.target.value)}
                  placeholder="Add or type another step…"
                  className="flex-1 bg-bg border border-selected/70 rounded px-2.5 py-1.5 text-xs text-fg placeholder:text-muted/60 focus:border-accent outline-none"
                />
                <button
                  type="submit"
                  disabled={!extraStep.trim()}
                  className="px-2.5 py-1.5 rounded bg-selected text-fg hover:text-accent text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Add
                </button>
              </form>
            </>
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 border-t border-selected/60 bg-bg/60 text-xs">
          <span className="text-[11px] text-muted">
            <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Ctrl+↵</kbd> create ·{' '}
            <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Esc</kbd> cancel
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeBreakdownModal}
              className="px-3 py-1 rounded text-muted hover:text-fg hover:bg-selected/40 cursor-pointer text-xs"
            >
              Cancel
            </button>
            <button
              ref={confirmBtnRef}
              id="btn-confirm-breakdown"
              type="button"
              disabled={loading || selectedTitles.length === 0}
              onClick={handleConfirm}
              className="px-3.5 py-1 rounded bg-accent text-bg hover:bg-accent-hover font-semibold text-xs disabled:opacity-40 cursor-pointer"
            >
              Add {selectedTitles.length} {selectedTitles.length === 1 ? 'subtask' : 'subtasks'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
