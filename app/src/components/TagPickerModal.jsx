import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';

export function TagPickerModal() {
  const {
    tagPickerOpen,
    closeTagPicker,
    activeTags,
    todos,
    selectedTagId,
    setSelectedTagId,
    setSelected,
    say,
  } = useTodo();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef(null);
  const listRef = useRef(null);

  // Memoize task counts per tag for O(1) lookup
  const tagCounts = useMemo(() => {
    if (!tagPickerOpen) return {};
    const counts = {};
    for (const t of todos) {
      for (const tag of t.tags || []) {
        counts[tag.id] = (counts[tag.id] || 0) + 1;
      }
    }
    return counts;
  }, [todos, tagPickerOpen]);

  // Build the list of all selectable items: 'All' + all tags
  const allItems = useMemo(() => {
    const list = [
      {
        id: 'all',
        name: 'All',
        displayName: 'All tasks',
        count: todos.length,
        slot: 1,
        color: null,
        isAll: true,
      },
    ];

    activeTags.forEach((tag, idx) => {
      list.push({
        id: tag.id,
        name: tag.name,
        displayName: `#${tag.name}`,
        count: tagCounts[tag.id] || 0,
        slot: idx + 2 <= 9 ? idx + 2 : null,
        color: tag.color || '#7aa2f7',
        isAll: false,
      });
    });

    return list;
  }, [activeTags, todos.length, tagCounts]);

  // Filter items based on search query
  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) => {
      if (item.isAll) {
        return 'all'.includes(q) || 'all tasks'.includes(q);
      }
      return item.name.toLowerCase().includes(q);
    });
  }, [allItems, query]);

  const wasOpenRef = useRef(false);
  const stateRef = useRef({ filteredItems, selectedIndex, handleSelect: null, closeTagPicker });

  // Reset query and set initial selection only when modal transitions to open
  useEffect(() => {
    if (tagPickerOpen && !wasOpenRef.current) {
      setQuery('');
      const initialIdx = allItems.findIndex((it) => String(it.id) === String(selectedTagId));
      setSelectedIndex(initialIdx >= 0 ? initialIdx : 0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
    wasOpenRef.current = tagPickerOpen;
  }, [tagPickerOpen, allItems, selectedTagId]);

  // Keep selected index in bounds when filtering
  useEffect(() => {
    setSelectedIndex((prev) => {
      if (filteredItems.length === 0) return 0;
      return Math.min(prev, filteredItems.length - 1);
    });
  }, [filteredItems.length]);

  // Auto-scroll the selected list item into view
  useEffect(() => {
    if (!tagPickerOpen) return;
    const activeEl = listRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, tagPickerOpen]);

  const handleSelect = (item) => {
    if (!item) return;
    setSelectedTagId(item.id);
    setSelected(0);
    say(item.isAll ? 'Filter: All tasks' : `Filter: #${item.name}`);
    closeTagPicker();
  };

  stateRef.current = { filteredItems, selectedIndex, handleSelect, closeTagPicker };

  useEffect(() => {
    if (!tagPickerOpen) return;
    function onDocKeyDown(e) {
      const { filteredItems: items, selectedIndex: idx, handleSelect: onSelect, closeTagPicker: onClose } = stateRef.current;
      if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'n' || e.key === 'j'))) {
        e.preventDefault();
        if (items.length > 0) {
          setSelectedIndex((prev) => (prev + 1) % items.length);
        }
      } else if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'p' || e.key === 'k'))) {
        e.preventDefault();
        if (items.length > 0) {
          setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (items.length > 0 && items[idx]) {
          onSelect(items[idx]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    document.addEventListener('keydown', onDocKeyDown);
    return () => document.removeEventListener('keydown', onDocKeyDown);
  }, [tagPickerOpen]);

  if (!tagPickerOpen) return null;

  return (
    <div
      id="tag-picker-backdrop"
      className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 font-mono"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeTagPicker();
      }}
      role="presentation"
    >
      <div
        id="tag-picker-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Choose Tag"
        className="w-full max-w-md bg-[#16161e] border border-selected/80 rounded-xl shadow-2xl flex flex-col overflow-hidden text-fg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header bar */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-selected/60 bg-surface/80 text-xs select-none">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent" />
            <span className="font-semibold text-accent tracking-wide uppercase text-[11px]">
              Choose Tag
            </span>
            <span className="text-muted text-[11px]">({filteredItems.length})</span>
          </div>
          <span className="text-muted text-[10px] flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 rounded bg-selected/80 border border-selected text-accent font-semibold text-[10px]">
              Esc
            </kbd>{' '}
            close
          </span>
        </div>

        {/* Search input bar */}
        <div className="relative flex items-center px-3 py-2 border-b border-selected/50 bg-[#1a1b26]/60">
          <span className="text-accent font-bold pl-1 pr-2 select-none text-sm">#</span>
          <input
            id="tag-picker-search"
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search tags or 'all'..."
            autoComplete="off"
            spellCheck="false"
            className="w-full bg-transparent text-fg placeholder:text-muted/60 text-xs font-mono outline-none border-none py-1 focus:ring-0 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedIndex(0);
                inputRef.current?.focus();
              }}
              className="text-muted hover:text-fg text-xs px-1.5 py-0.5 cursor-pointer rounded hover:bg-selected/50"
              title="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        {/* Tag items list */}
        <div
          id="tag-picker-list"
          ref={listRef}
          role="listbox"
          className="max-h-64 overflow-y-auto p-1.5 space-y-0.5 text-xs select-none focus:outline-none"
        >
          {filteredItems.length === 0 ? (
            <div className="p-6 text-center text-muted text-xs">
              No tags matching "{query}"
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isHighlighted = idx === selectedIndex;
              const isCurrentActive = String(item.id) === String(selectedTagId);

              return (
                <div
                  key={`tag-choice-${item.id}`}
                  data-index={idx}
                  role="option"
                  aria-selected={isHighlighted}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                    isHighlighted
                      ? 'bg-selected text-fg font-medium border border-accent/40 shadow-xs'
                      : 'text-fg/80 hover:bg-selected/40 border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Active highlight cursor indicator */}
                    <span
                      className={`text-[10px] w-2.5 text-center ${
                        isHighlighted ? 'text-accent opacity-100 font-bold' : 'opacity-0'
                      }`}
                    >
                      ▶
                    </span>

                    {/* Color dot or icon */}
                    {item.isAll ? (
                      <span className="w-2.5 h-2.5 rounded-full bg-accent/80 shrink-0" />
                    ) : (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                    )}

                    <span
                      className={`truncate ${
                        isHighlighted ? 'text-fg' : 'text-fg/90'
                      }`}
                      style={
                        !item.isAll && isHighlighted && item.color
                          ? { color: item.color }
                          : undefined
                      }
                    >
                      {item.displayName}
                    </span>

                    {isCurrentActive && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-accent/20 text-accent font-semibold border border-accent/30 shrink-0">
                        active
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 text-muted">
                    <span className="text-[11px] opacity-70">
                      ({item.count})
                    </span>

                    {item.slot && (
                      <kbd
                        className={`px-1 py-0.2 rounded text-[10px] font-bold border ${
                          isHighlighted
                            ? 'bg-accent text-[#1a1b26] border-accent'
                            : 'bg-selected/60 text-muted/90 border-selected'
                        }`}
                      >
                        {item.slot}
                      </kbd>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts hint */}
        <div className="px-4 py-2 border-t border-selected/40 bg-surface/60 flex items-center justify-between text-[11px] text-muted select-none">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 rounded bg-selected/80 border border-selected text-accent font-semibold text-[10px]">
                ↑↓
              </kbd>{' '}
              navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.2 rounded bg-selected/80 border border-selected text-accent font-semibold text-[10px]">
                ↵
              </kbd>{' '}
              choose
            </span>
          </div>
          <span className="opacity-60 text-[10px]">
            {filteredItems.length} available
          </span>
        </div>
      </div>
    </div>
  );
}
