import React, { useState } from 'react';
import { useTodo } from '../context/TodoContext';
import { Plus, Search, Eye, EyeOff, Sparkles, RotateCcw, SpellCheck, GitBranch, Tags } from 'lucide-react';

export function FloatingActionBar() {
  const {
    openPrompt,
    hideDone,
    setHideDone,
    undo,
    aiReorder,
    aiFix,
    openBreakdownModal,
    runAutoTag,
    inlineSearchOpen,
    setInlineSearchOpen,
    current,
    run,
    filter,
  } = useTodo();

  const [aiMenuOpen, setAiMenuOpen] = useState(false);

  const handleAiPrioritize = () => {
    setAiMenuOpen(false);
    run('Asking AI to prioritise…', aiReorder);
  };

  const handleAiFix = () => {
    setAiMenuOpen(false);
    if (current?.kind === 'todo') {
      run('Fixing grammar…', () => aiFix(current.todo));
    } else {
      run('Fixing all open todos…', () => aiFix());
    }
  };

  return (
    <>
      {/* AI Quick Menu Popover */}
      {aiMenuOpen && (
        <div
          onClick={() => setAiMenuOpen(false)}
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-xs flex items-end justify-center pb-24 px-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-surface border border-accent/40 rounded-2xl p-3 shadow-2xl space-y-2 animate-in fade-in slide-in-from-bottom-4 duration-150"
          >
            <div className="flex items-center gap-2 px-2 py-1 text-xs font-mono text-accent font-semibold">
              <Sparkles className="w-4 h-4" />
              <span>AI ASSISTANT</span>
            </div>

            <button
              type="button"
              onClick={handleAiPrioritize}
              className="w-full flex items-center justify-between p-2.5 rounded-xl bg-selected/40 hover:bg-selected/70 text-fg text-xs font-mono active:scale-98 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-accent" />
                <span>Prioritize Open Tasks</span>
              </div>
              <kbd className="px-1.5 py-0.5 rounded bg-selected text-[10px] text-muted">r</kbd>
            </button>

            <button
              type="button"
              onClick={handleAiFix}
              className="w-full flex items-center justify-between p-2.5 rounded-xl bg-selected/40 hover:bg-selected/70 text-fg text-xs font-mono active:scale-98 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <SpellCheck className="w-4 h-4 text-cyan-300" />
                <span>Fix Spelling & Grammar</span>
              </div>
              <kbd className="px-1.5 py-0.5 rounded bg-selected text-[10px] text-muted">f</kbd>
            </button>

            <button
              type="button"
              disabled={!current?.todo}
              onClick={() => {
                setAiMenuOpen(false);
                if (current?.todo) openBreakdownModal(current.todo);
              }}
              className="w-full flex items-center justify-between p-2.5 rounded-xl bg-selected/40 hover:bg-selected/70 disabled:opacity-40 text-fg text-xs font-mono active:scale-98 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <GitBranch className="w-4 h-4 text-purple-300" />
                <span>Break Down Selected Task</span>
              </div>
              <kbd className="px-1.5 py-0.5 rounded bg-selected text-[10px] text-muted">B</kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setAiMenuOpen(false);
                run('Asking AI to categorize untagged tasks…', runAutoTag);
              }}
              className="w-full flex items-center justify-between p-2.5 rounded-xl bg-selected/40 hover:bg-selected/70 text-fg text-xs font-mono active:scale-98 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <Tags className="w-4 h-4 text-emerald-300" />
                <span>Auto-Tag Untagged Tasks</span>
              </div>
              <span className="text-[10px] text-muted">AI</span>
            </button>
          </div>
        </div>
      )}

      {/* Persistent Bottom Bar with FAB */}
      <div className="bg-surface/90 backdrop-blur-md border-t border-selected/40 px-4 py-2.5 flex items-center justify-between select-none z-20">
        {/* Left tools: Search, Hide Done, Undo, AI */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setInlineSearchOpen((prev) => !prev)}
            title="Search / Filter (/)"
            className={`w-10 h-10 flex items-center justify-center rounded-xl transition-all active:scale-95 cursor-pointer ${
              filter || inlineSearchOpen
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'text-muted hover:text-fg hover:bg-selected/40'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setHideDone((prev) => !prev)}
            title={hideDone ? 'Show Done (h)' : 'Hide Done (h)'}
            className={`w-10 h-10 flex items-center justify-center rounded-xl transition-all active:scale-95 cursor-pointer ${
              hideDone
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'text-muted hover:text-fg hover:bg-selected/40'
            }`}
          >
            {hideDone ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setAiMenuOpen((prev) => !prev)}
            title="AI Tools (r / f)"
            className={`w-10 h-10 flex items-center justify-center rounded-xl transition-all active:scale-95 cursor-pointer ${
              aiMenuOpen
                ? 'bg-accent text-[#1a1b26]'
                : 'text-accent/90 hover:text-accent hover:bg-selected/40'
            }`}
          >
            <Sparkles className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => run(null, undo)}
            title="Undo (u)"
            className="w-10 h-10 flex items-center justify-center rounded-xl text-muted hover:text-fg hover:bg-selected/40 transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Floating Action Button (FAB) for Add Todo */}
        <button
          type="button"
          onClick={() => openPrompt('add', '', 'New todo')}
          title="New Todo (a)"
          aria-label="Add new task"
          className="w-12 h-12 rounded-2xl bg-accent text-[#1a1b26] flex items-center justify-center shadow-lg shadow-accent/25 hover:bg-accent-hover active:scale-90 transition-all cursor-pointer font-bold shrink-0"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </button>
      </div>
    </>
  );
}
