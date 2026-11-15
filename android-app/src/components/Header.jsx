import React, { useRef, useEffect } from 'react';
import { useTodo } from '../context/TodoContext';
import { RefreshCw, HelpCircle, Settings, WifiOff, Search, ArrowUpDown, X } from 'lucide-react';

const QUICK_FILTER_CHIPS = ['is:untagged', 'has:notes', 'has:subtasks', 'is:done'];

export function Header() {
  const {
    todos,
    filter,
    setFilter,
    setSelected,
    hideDone,
    selectedTagId,
    tags,
    refreshData,
    openConfigModal,
    openWorkspaceModal,
    activeWorkspace,
    setHelpOpen,
    connectionStatus,
    reorderMode,
    setReorderMode,
    inlineSearchOpen,
    setInlineSearchOpen,
  } = useTodo();
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (inlineSearchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 30);
    }
  }, [inlineSearchOpen]);

  const currentTag =
    selectedTagId !== 'all'
      ? tags.find((t) => String(t.id) === String(selectedTagId))
      : null;

  const activeTodos =
    selectedTagId !== 'all'
      ? todos.filter((t) =>
          (t.tags || []).some((tt) => String(tt.id) === String(selectedTagId))
        )
      : todos;

  const openCount = activeTodos.filter((t) => !t.done).length;
  const doneCount = activeTodos.filter((t) => t.done).length;
  const totalCount = activeTodos.length;
  const percent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <header className="flex flex-col border-b border-selected/40 bg-surface/80 backdrop-blur-md sticky top-0 z-20 select-none">
      <div className="flex items-center justify-between px-4 py-2.5">
        {/* Brand & Connection Status */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full transition-colors ${
                connectionStatus.connected
                  ? 'bg-success ring-2 ring-success/30'
                  : connectionStatus.reconnecting
                  ? 'bg-amber-400 animate-pulse ring-2 ring-amber-400/30'
                  : 'bg-error ring-2 ring-error/30'
              }`}
            />
            <h1 className="text-sm font-bold text-accent tracking-wider font-mono uppercase">
              Shalimer
            </h1>
          </div>

          {activeWorkspace && (
            <button
              type="button"
              onClick={openWorkspaceModal}
              title={`Workspace: ${activeWorkspace.name} · Tap or press w to switch`}
              aria-label={`Switch workspace (${activeWorkspace.name})`}
              className="min-h-8 px-2 py-1 rounded-lg bg-selected/50 hover:bg-selected active:scale-95 text-[11px] font-mono text-fg/90 border border-selected/80 flex items-center gap-1 max-w-[120px] truncate cursor-pointer"
            >
              <span className="text-accent">@</span>
              <span className="truncate">{activeWorkspace.name}</span>
            </button>
          )}

          {filter && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-accent/15 text-accent border border-accent/30 max-w-[120px] truncate">
              /{filter}
            </span>
          )}
        </div>

        {/* Action icons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setInlineSearchOpen((prev) => !prev)}
            title="Search tasks (/)"
            aria-label="Toggle search bar"
            aria-pressed={inlineSearchOpen || Boolean(filter)}
            className={`w-9 h-9 flex items-center justify-center rounded-md active:scale-95 transition-all cursor-pointer ${
              inlineSearchOpen || filter
                ? 'bg-accent/20 text-accent'
                : 'text-muted hover:text-accent hover:bg-selected/40'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setReorderMode((prev) => !prev)}
            title="Toggle reorder mode"
            aria-label="Toggle reorder mode"
            aria-pressed={reorderMode}
            className={`w-9 h-9 flex items-center justify-center rounded-md active:scale-95 transition-all cursor-pointer ${
              reorderMode
                ? 'bg-accent/20 text-accent ring-1 ring-accent/40'
                : 'text-muted hover:text-accent hover:bg-selected/40'
            }`}
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={refreshData}
            title="Refresh (R)"
            aria-label="Refresh"
            className="w-9 h-9 flex items-center justify-center rounded-md text-muted hover:text-accent hover:bg-selected/40 active:scale-95 transition-all cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            title="Help & Shortcuts (?)"
            aria-label="Help"
            className="w-9 h-9 flex items-center justify-center rounded-md text-muted hover:text-accent hover:bg-selected/40 active:scale-95 transition-all"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => openConfigModal()}
            title="Settings & Server Config (c)"
            aria-label="Settings"
            className="w-9 h-9 flex items-center justify-center rounded-md text-muted hover:text-accent hover:bg-selected/40 active:scale-95 transition-all"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Progress & Count Bar */}
      <div className="flex items-center justify-between px-4 pb-2 text-[11.5px] font-mono text-muted/80">
        <div className="flex items-center gap-2">
          <span>{openCount} open</span>
          {doneCount > 0 && <span>· {doneCount} done</span>}
          {currentTag && <span className="text-accent font-medium">· #{currentTag.name}</span>}
          {hideDone && <span>· done hidden</span>}
        </div>

        {totalCount > 0 && (
          <div className="flex items-center gap-2">
            <div className="w-16 h-1.5 bg-selected/80 rounded-full overflow-hidden">
              <div
                className="h-full bg-accent transition-all duration-300"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-muted">{percent}%</span>
          </div>
        )}
      </div>

      {/* Inline live search drawer */}
      {(inlineSearchOpen || filter) && (
        <div className="px-4 pb-2.5 pt-1 border-t border-selected/30 bg-bg/50 space-y-2">
          <div className="flex items-center gap-2 bg-surface border border-selected/70 focus-within:border-accent rounded-xl px-3 min-h-11">
            <Search className="w-4 h-4 text-accent shrink-0" />
            <input
              id="mobile-search-input"
              ref={searchInputRef}
              type="search"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setSelected(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setFilter('');
                  setInlineSearchOpen(false);
                  searchInputRef.current?.blur();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  searchInputRef.current?.blur();
                }
              }}
              placeholder="Filter text, #tag, has:notes, is:untagged…"
              aria-label="Filter tasks"
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-muted/60 outline-none border-0 font-mono py-1.5"
            />
            {(filter || inlineSearchOpen) && (
              <button
                type="button"
                onClick={() => {
                  if (filter) {
                    setFilter('');
                  } else {
                    setInlineSearchOpen(false);
                  }
                }}
                aria-label={filter ? 'Clear search' : 'Close search'}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-muted hover:text-fg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {QUICK_FILTER_CHIPS.map((token) => {
              const active = filter.toLowerCase().includes(token);
              return (
                <button
                  key={token}
                  type="button"
                  onClick={() => {
                    const next = active
                      ? filter.replace(new RegExp(`\\b${token}\\b`, 'ig'), '').replace(/\s+/g, ' ').trim()
                      : `${filter ? `${filter} ` : ''}${token}`;
                    setFilter(next);
                    setSelected(0);
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono border shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-accent/20 border-accent text-accent font-semibold'
                      : 'bg-surface border-selected/60 text-muted hover:text-fg'
                  }`}
                >
                  {token}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Connection warning banner if offline or reconnecting */}
      {!connectionStatus.connected && (
        <div className="bg-amber-500/15 border-t border-amber-500/30 px-4 py-1 text-xs font-mono text-amber-300 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            {connectionStatus.reconnecting ? 'Reconnecting to server…' : 'Server disconnected'}
          </span>
          <button
            onClick={() => openConfigModal()}
            className="underline hover:text-amber-200 text-[11px]"
          >
            Config
          </button>
        </div>
      )}
    </header>
  );
}
