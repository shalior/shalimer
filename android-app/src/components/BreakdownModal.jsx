import React, { useState, useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';
import { X, Sparkles, Plus } from 'lucide-react';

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
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement;
      setItems((steps || []).map((title, idx) => ({ key: `m-${idx}-${Date.now()}`, title, checked: true })));
      setExtraStep('');
    } else if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
      previousFocusRef.current.focus?.();
      previousFocusRef.current = null;
    }
  }, [open, steps]);

  if (!open || !todo) return null;

  const selectedTitles = items.filter((it) => it.checked && it.title.trim()).map((it) => it.title.trim());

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

  const handleConfirm = async () => {
    if (selectedTitles.length === 0) return;
    const targetTodo = todo;
    const titles = [...selectedTitles];
    closeBreakdownModal();
    await run(null, () => createBatchSubtasks(targetTodo, titles));
  };

  return (
    <div
      onClick={closeBreakdownModal}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="android-breakdown-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-surface border-t sm:border border-selected/80 rounded-t-3xl sm:rounded-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-fg font-mono"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-selected/50 bg-bg/60">
          <div className="flex items-center gap-2 min-w-0 pr-2">
            <Sparkles className="w-4 h-4 text-accent shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-accent font-semibold uppercase tracking-wider">
                AI Breakdown
              </div>
              <h2 id="android-breakdown-title" className="text-sm font-semibold text-fg truncate">
                {todo.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={closeBreakdownModal}
            aria-label="Close breakdown modal"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-fg hover:bg-selected/40 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-xs text-muted">
              <div className="w-6 h-6 rounded-full border-2 border-accent/30 border-t-accent animate-spin" />
              <span>Generating actionable subtasks…</span>
            </div>
          ) : (
            <>
              {error && (
                <div className="p-3 rounded-xl border border-error/50 bg-error/15 text-error text-xs flex items-center justify-between gap-2">
                  <span className="break-words">{error}</span>
                  <button
                    type="button"
                    onClick={() => openBreakdownModal(todo)}
                    className="min-h-9 px-3 rounded-lg bg-error/25 text-error font-semibold shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {items.length > 0 && (
                <div className="space-y-2">
                  {items.map((it) => (
                    <div
                      key={it.key}
                      className="flex items-center gap-2.5 p-2 rounded-xl bg-surface-card/70 border border-selected/50"
                    >
                      <button
                        type="button"
                        onClick={() => toggleItem(it.key)}
                        aria-label={it.checked ? 'Uncheck step' : 'Check step'}
                        className="w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <span
                          className={`w-5 h-5 rounded flex items-center justify-center border text-xs ${
                            it.checked
                              ? 'bg-accent/20 border-accent text-accent font-bold'
                              : 'border-muted/60 text-transparent'
                          }`}
                        >
                          {it.checked ? '✓' : ''}
                        </span>
                      </button>
                      <input
                        type="text"
                        value={it.title}
                        onChange={(e) => updateItemTitle(it.key, e.target.value)}
                        className="flex-1 bg-transparent text-fg text-sm outline-none border-0 py-1"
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
                  placeholder="Add another step…"
                  className="flex-1 bg-selected/30 border border-selected/60 rounded-xl px-3 py-2 text-sm text-fg placeholder:text-muted/60 focus:border-accent outline-none min-h-11"
                />
                <button
                  type="submit"
                  disabled={!extraStep.trim()}
                  aria-label="Add step"
                  className="w-11 h-11 flex items-center justify-center rounded-xl bg-selected text-fg disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-selected/40 bg-bg/60 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={closeBreakdownModal}
            className="min-h-11 px-4 rounded-xl text-muted hover:text-fg text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || selectedTitles.length === 0}
            onClick={handleConfirm}
            className="min-h-11 px-5 rounded-xl bg-accent text-[#1a1b26] font-bold text-xs disabled:opacity-40 cursor-pointer active:scale-95 transition-transform"
          >
            Add {selectedTitles.length} {selectedTitles.length === 1 ? 'subtask' : 'subtasks'}
          </button>
        </div>
      </div>
    </div>
  );
}
