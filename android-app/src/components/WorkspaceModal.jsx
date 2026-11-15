import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';
import { Layers, X, Check, Settings, Search } from 'lucide-react';

export function WorkspaceModal() {
  const {
    workspaceModalOpen,
    closeWorkspaceModal,
    workspaces,
    activeWorkspaceId,
    switchWorkspace,
    openConfigModal,
  } = useTodo();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const items = useMemo(
    () =>
      (workspaces || []).map((ws, idx) => ({
        ...ws,
        slot: idx < 9 ? idx + 1 : null,
        isActive: ws.id === activeWorkspaceId,
      })),
    [workspaces, activeWorkspaceId]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (ws) =>
        ws.name.toLowerCase().includes(q) ||
        (ws.baseUrl || '').toLowerCase().includes(q)
    );
  }, [items, query]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (workspaceModalOpen && !wasOpenRef.current) {
      setQuery('');
      const initialIdx = items.findIndex((ws) => ws.id === activeWorkspaceId);
      setSelectedIndex(initialIdx >= 0 ? initialIdx : 0);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
    wasOpenRef.current = workspaceModalOpen;
  }, [workspaceModalOpen, items, activeWorkspaceId]);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (filteredItems.length === 0) return 0;
      return Math.min(prev, filteredItems.length - 1);
    });
  }, [filteredItems.length]);

  useEffect(() => {
    if (!workspaceModalOpen) return;
    const activeEl = listRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedIndex, workspaceModalOpen]);

  const stateRef = useRef({ items, filteredItems, selectedIndex, switchWorkspace, closeWorkspaceModal, openConfigModal });
  stateRef.current = { items, filteredItems, selectedIndex, switchWorkspace, closeWorkspaceModal, openConfigModal };

  useEffect(() => {
    if (!workspaceModalOpen) return;
    function onDocKeyDown(e) {
      if (e.isComposing || e.keyCode === 229) return;
      const {
        items: allItems,
        filteredItems: curItems,
        selectedIndex: idx,
        switchWorkspace: onSwitch,
        closeWorkspaceModal: onClose,
        openConfigModal: onConfig,
      } = stateRef.current;

      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        const target = allItems[parseInt(e.key, 10) - 1];
        if (target) onSwitch(target.id);
        return;
      }

      if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'n' || e.key === 'j'))) {
        e.preventDefault();
        if (curItems.length > 0) setSelectedIndex((prev) => (prev + 1) % curItems.length);
      } else if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'p' || e.key === 'k'))) {
        e.preventDefault();
        if (curItems.length > 0) setSelectedIndex((prev) => (prev - 1 + curItems.length) % curItems.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (curItems[idx]) onSwitch(curItems[idx].id);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        onClose();
        onConfig();
      }
    }
    document.addEventListener('keydown', onDocKeyDown);
    return () => document.removeEventListener('keydown', onDocKeyDown);
  }, [workspaceModalOpen]);

  if (!workspaceModalOpen) return null;

  return (
    <div
      onClick={closeWorkspaceModal}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Switch Workspace"
        className="w-full sm:max-w-md bg-surface border-t sm:border border-selected/80 rounded-t-2xl sm:rounded-2xl max-h-[82vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-selected/40 bg-surface/50">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold text-fg font-mono uppercase tracking-wider">
              Switch Workspace
            </h2>
          </div>
          <button
            type="button"
            onClick={closeWorkspaceModal}
            aria-label="Close workspace switcher"
            className="w-10 h-10 flex items-center justify-center rounded-xl text-muted hover:text-fg hover:bg-selected/40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-selected/30 bg-bg/40">
          <div className="flex items-center gap-2 bg-surface border border-selected/70 focus-within:border-accent rounded-xl px-3 min-h-12">
            <Search className="w-4 h-4 text-accent shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder="Filter workspaces…"
              autoComplete="off"
              spellCheck={false}
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-muted/60 outline-none border-0 font-mono"
            />
          </div>
        </div>

        <ul ref={listRef} className="list-none m-0 p-3 overflow-y-auto flex-1 space-y-2">
          {filteredItems.length === 0 ? (
            <li className="py-8 text-center text-xs font-mono text-muted">
              No workspaces matching &ldquo;{query}&rdquo;
            </li>
          ) : (
            filteredItems.map((ws, idx) => {
              const isHighlighted = idx === selectedIndex;
              return (
                <li key={ws.id} data-index={idx}>
                  <button
                    type="button"
                    onClick={() => switchWorkspace(ws.id)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`w-full min-h-12 flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left font-mono transition-colors cursor-pointer border ${
                      ws.isActive
                        ? 'bg-accent/15 border-accent/60 text-fg'
                        : isHighlighted
                          ? 'bg-selected/70 border-selected text-fg'
                          : 'bg-selected/25 border-transparent text-fg/90 hover:bg-selected/45'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {ws.slot && (
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 ${
                            ws.isActive
                              ? 'bg-accent text-[#1a1b26]'
                              : 'bg-selected/80 text-muted'
                          }`}
                        >
                          {ws.slot}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{ws.name}</div>
                        <div className="text-[11px] text-muted truncate">
                          {ws.baseUrl || 'No URL configured'}
                        </div>
                      </div>
                    </div>
                    {ws.isActive && <Check className="w-4 h-4 text-accent shrink-0" />}
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="px-4 py-3 border-t border-selected/40 bg-bg/40 flex items-center justify-between">
          <span className="text-[11px] font-mono text-muted">
            {items.length} {items.length === 1 ? 'workspace' : 'workspaces'}
          </span>
          <button
            type="button"
            onClick={() => {
              closeWorkspaceModal();
              openConfigModal();
            }}
            className="min-h-10 px-3 rounded-xl bg-selected/50 hover:bg-selected text-accent text-xs font-mono font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Manage Workspaces</span>
          </button>
        </div>
      </div>
    </div>
  );
}
