import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';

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
  const stateRef = useRef({ items, filteredItems, selectedIndex, handleSelect: null, closeWorkspaceModal, openConfigModal });

  useEffect(() => {
    if (workspaceModalOpen && !wasOpenRef.current) {
      setQuery('');
      const initialIdx = items.findIndex((ws) => ws.id === activeWorkspaceId);
      setSelectedIndex(initialIdx >= 0 ? initialIdx : 0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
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

  const handleSelect = (ws) => {
    if (!ws) return;
    switchWorkspace(ws.id);
  };

  stateRef.current = { items, filteredItems, selectedIndex, handleSelect, closeWorkspaceModal, openConfigModal };

  useEffect(() => {
    if (!workspaceModalOpen) return;
    function onDocKeyDown(e) {
      if (e.isComposing || e.keyCode === 229) return;
      const {
        items: allItems,
        filteredItems: curItems,
        selectedIndex: idx,
        handleSelect: onSelect,
        closeWorkspaceModal: onClose,
        openConfigModal: onConfig,
      } = stateRef.current;

      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        const target = allItems[parseInt(e.key, 10) - 1];
        if (target) onSelect(target);
        return;
      }

      if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'n' || e.key === 'j'))) {
        e.preventDefault();
        if (curItems.length > 0) {
          setSelectedIndex((prev) => (prev + 1) % curItems.length);
        }
      } else if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'p' || e.key === 'k'))) {
        e.preventDefault();
        if (curItems.length > 0) {
          setSelectedIndex((prev) => (prev - 1 + curItems.length) % curItems.length);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (curItems.length > 0 && curItems[idx]) {
          onSelect(curItems[idx]);
        }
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
      id="workspace-modal-backdrop"
      className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 font-mono"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeWorkspaceModal();
      }}
    >
      <div
        id="workspace-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-modal-title"
        className="bg-bg border border-muted/60 rounded-lg w-full max-w-[460px] shadow-2xl flex flex-col max-h-[80vh] overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-selected/60 bg-surface/40">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent"></span>
            <h2 id="workspace-modal-title" className="m-0 text-xs font-semibold text-accent uppercase tracking-wider">
              Switch Workspace
            </h2>
          </div>
          <span className="text-[11px] text-muted">
            {items.length} {items.length === 1 ? 'workspace' : 'workspaces'}
          </span>
        </div>

        <div className="p-2.5 border-b border-selected/50 bg-surface/20">
          <div className="relative flex items-center">
            <input
              id="workspace-search-input"
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder="Filter workspaces by name or URL…"
              autoComplete="off"
              spellCheck={false}
              className="w-full px-3 py-1.5 pr-7 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedIndex(0);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                title="Clear search"
                className="absolute right-1.5 text-muted hover:text-fg text-xs px-1.5 py-0.5 cursor-pointer rounded hover:bg-selected/50"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <ul
          ref={listRef}
          role="listbox"
          className="list-none m-0 p-1.5 overflow-y-auto flex-1 space-y-1"
        >
          {filteredItems.length === 0 ? (
            <li className="py-6 text-center text-xs text-muted">
              No workspaces matching &ldquo;{query}&rdquo;
            </li>
          ) : (
            filteredItems.map((ws, idx) => {
              const isHighlighted = idx === selectedIndex;
              return (
                <li
                  key={ws.id}
                  data-index={idx}
                  data-workspace-id={ws.id}
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleSelect(ws)}
                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded cursor-pointer transition-colors border ${
                    isHighlighted
                      ? 'bg-selected text-fg border-accent/50'
                      : 'text-fg/85 hover:bg-selected/45 border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {ws.slot ? (
                      <kbd
                        className={`px-1.5 py-0.2 rounded text-[10px] font-bold border shrink-0 ${
                          ws.isActive
                            ? 'bg-accent text-bg border-accent'
                            : 'bg-surface text-muted border-selected'
                        }`}
                      >
                        {ws.slot}
                      </kbd>
                    ) : (
                      <span className="w-5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold truncate">{ws.name}</span>
                        {ws.isActive && (
                          <span className="px-1.5 py-0.2 rounded bg-accent/20 text-accent text-[10px] font-semibold">
                            active
                          </span>
                        )}
                        {ws.autoSpawn && (
                          <span className="px-1.5 py-0.2 rounded bg-selected/80 text-muted text-[10px]">
                            local
                          </span>
                        )}
                        {ws.proxy && (
                          <span className="px-1.5 py-0.2 rounded bg-selected/80 text-muted text-[10px]">
                            proxy
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted truncate">
                        {ws.baseUrl || 'No URL configured'}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })
          )}
        </ul>

        <div className="px-3.5 py-2 border-t border-selected/60 bg-surface/30 flex items-center justify-between text-[11px] text-muted">
          <span>↑↓ navigate · ↵ switch · Ctrl+1..9 jump</span>
          <button
            type="button"
            id="btn-manage-workspaces"
            onClick={() => {
              closeWorkspaceModal();
              openConfigModal();
            }}
            className="text-accent hover:underline bg-transparent border-0 p-0 text-[11px] font-mono cursor-pointer"
          >
            Manage (c)
          </button>
        </div>
      </div>
    </div>
  );
}
