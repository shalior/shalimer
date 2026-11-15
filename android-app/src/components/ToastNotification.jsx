import React from 'react';
import { useTodo } from '../context/TodoContext';
import { Check, AlertCircle, Loader2, Undo2 } from 'lucide-react';

const TONE_STYLES = {
  error: 'border-error/50 text-error',
  success: 'border-success/40 text-fg',
  progress: 'border-accent/40 text-fg',
  info: 'border-selected text-fg',
};

export function ToastNotification() {
  const { status, canUndo, run, undo } = useTodo();

  if (!status.text) return null;

  const hasUndoHint = /\s*u to undo\.?$/i.test(status.text);
  const displayText = hasUndoHint
    ? status.text.replace(/\s*\.?\s*u to undo\.?$/i, (m) => (m.trim().startsWith('.') || status.text.replace(/\s*u to undo\.?$/i, '').trim().endsWith('.') ? '' : '')).replace(/\.\s*$/, '.') || 'Done.'
    : status.text;

  const kind = status.isError ? 'error' : status.kind || 'info';
  const toneClass = TONE_STYLES[kind] || TONE_STYLES.info;
  const showUndo = hasUndoHint && canUndo && kind !== 'error' && kind !== 'progress';

  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={kind === 'error' ? 'assertive' : 'polite'}
      className={`fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.5rem)] left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-2rem)] select-none toast-enter ${
        showUndo ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      <div
        className={`flex items-center gap-2 px-3.5 py-2 rounded-lg bg-surface-card/95 border text-xs font-mono shadow-xl ${toneClass}`}
      >
        {kind === 'error' ? (
          <AlertCircle className="w-3.5 h-3.5 text-error shrink-0" />
        ) : kind === 'success' ? (
          <Check className="w-3.5 h-3.5 text-success shrink-0" />
        ) : kind === 'progress' ? (
          <Loader2 className="w-3.5 h-3.5 text-accent motion-safe:animate-spin shrink-0" />
        ) : (
          <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
        )}
        <span className="truncate leading-tight">{displayText}</span>
        {showUndo && (
          <button
            type="button"
            onClick={() => run(null, undo)}
            className="ml-1 px-2.5 py-1 min-h-8 rounded-md bg-accent/20 hover:bg-accent/35 text-accent border border-accent/40 font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-transform"
          >
            <Undo2 className="w-3 h-3" />
            <span>Undo</span>
          </button>
        )}
      </div>
    </div>
  );
}
