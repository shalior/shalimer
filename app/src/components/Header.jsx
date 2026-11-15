import React from 'react';
import { useTodo } from '../context/TodoContext';

export function Header() {
  const {
    todos,
    filter,
    hideDone,
    selectedTagId,
    tags,
    refreshData,
    connectionStatus,
    stale,
    alwaysOnTop,
    toggleAlwaysOnTop,
    activeWorkspace,
    openWorkspaceModal,
  } = useTodo();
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

  const countText =
    `${openCount} open` +
    (currentTag ? ` · #${currentTag.name}` : '') +
    (filter ? ` · /${filter}` : '') +
    (hideDone ? ' · done hidden' : '');

  const percent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const statusDotClass = connectionStatus?.connected
    ? 'bg-success ring-success/30'
    : connectionStatus?.reconnecting
      ? 'bg-[#e0af68] ring-[#e0af68]/30 motion-safe:animate-pulse'
      : connectionStatus?.error
        ? 'bg-error ring-error/30'
        : 'bg-accent ring-accent/30';

  const statusDotTitle = connectionStatus?.connected
    ? 'Connected (live SSE sync)'
    : connectionStatus?.reconnecting
      ? connectionStatus.error
        ? `Reconnecting: ${connectionStatus.error}`
        : 'Connecting to backend…'
      : connectionStatus?.error
        ? connectionStatus.error
        : 'Shalimer';

  return (
    <header className="flex items-center justify-between px-5 pt-3.5 pb-2.5 select-none border-b border-selected/40 bg-surface/20">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <span
            id="connection-dot"
            title={statusDotTitle}
            aria-label={statusDotTitle}
            className={`w-2 h-2 rounded-full ring-2 transition-colors ${statusDotClass}`}
          ></span>
          <h1 className="m-0 text-sm font-semibold text-accent tracking-wide font-mono uppercase">
            Shalimer
          </h1>
          {activeWorkspace && (
            <button
              id="btn-workspace"
              type="button"
              onClick={openWorkspaceModal}
              title={`Workspace: ${activeWorkspace.name} (${activeWorkspace.baseUrl || 'unconfigured'}) · Press w to switch`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono bg-selected/60 hover:bg-selected text-fg/90 hover:text-accent border border-selected/90 hover:border-accent/40 transition-colors cursor-pointer max-w-[140px] truncate"
            >
              <span className="text-accent/80">@</span>
              <span className="truncate">{activeWorkspace.name}</span>
            </button>
          )}
        </div>
        {filter && (
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono bg-accent/15 text-accent border border-accent/30 truncate">
            <span className="opacity-70">filter:</span>
            <span className="font-semibold">{filter}</span>
          </span>
        )}
        {stale && (
          <span
            title="Live backend updates queued until you finish editing"
            className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono bg-selected/70 text-accent border border-accent/30"
          >
            updates queued
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span id="count" className="text-xs font-mono text-muted">
          {countText}
        </span>
        {totalCount > 0 && (
          <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-selected/60">
            <div className="w-14 h-1.5 bg-selected/80 rounded-full overflow-hidden">
              <div
                className="h-full bg-accent transition-all duration-300"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-muted/80">
              {percent}%
            </span>
          </div>
        )}
        <button
          id="btn-pin"
          type="button"
          onClick={toggleAlwaysOnTop}
          title={alwaysOnTop ? 'Unpin Always-on-Top (P)' : 'Pin Always-on-Top (P)'}
          aria-pressed={alwaysOnTop}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer border ${
            alwaysOnTop
              ? 'bg-accent/20 text-accent border-accent/50 font-semibold'
              : 'border-transparent text-muted/70 hover:text-accent hover:bg-selected/50'
          }`}
        >
          <span>{alwaysOnTop ? 'PINNED' : 'PIN'}</span>
        </button>
        <button
          id="btn-refresh"
          type="button"
          onClick={refreshData}
          title="Refresh data (R)"
          className="flex items-center justify-center p-1 rounded text-muted hover:text-accent hover:bg-selected/50 transition-colors focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-3.5 h-3.5"
          >
            <path
              fillRule="evenodd"
              d="M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h2.433a.75.75 0 000-1.5H4.5a.75.75 0 00-.75.75v3.732a.75.75 0 001.5 0v-2.149l.418.418a7 7 0 0011.897-3.356.75.75 0 10-1.453-.39zm-10.624-2.85a5.5 5.5 0 019.201-2.465l.312.311H11.77a.75.75 0 000 1.5h3.732a.75.75 0 00.75-.75V3.44a.75.75 0 00-1.5 0v2.149l-.418-.418A7 7 0 002.437 8.528a.75.75 0 101.453.39z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}
