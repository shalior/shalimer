import React, { useMemo, useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';

export function TagNav() {
  const {
    activeTags,
    todos,
    selectedTagId,
    setSelectedTagId,
    openTagModal,
    prefixActive,
    say,
  } = useTodo();

  const navContainerRef = useRef(null);

  const allCount = todos.length;

  // Memoize task counts per tag for O(1) lookup
  const tagCounts = useMemo(() => {
    const counts = {};
    for (const t of todos) {
      for (const tag of t.tags || []) {
        counts[tag.id] = (counts[tag.id] || 0) + 1;
      }
    }
    return counts;
  }, [todos]);

  // Scroll active tag into view whenever selection changes or tags update
  useEffect(() => {
    if (!navContainerRef.current) return;
    const activeEl = navContainerRef.current.querySelector('[data-active="true"]');
    if (!activeEl) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    activeEl.scrollIntoView?.({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'nearest',
    });
  }, [selectedTagId, activeTags]);

  // Allow horizontal scrolling with standard mouse wheel over the tags bar
  useEffect(() => {
    const el = navContainerRef.current;
    if (!el) return;
    const handleWheel = (e) => {
      if (e.deltaY && !e.deltaX) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const handleSelect = (id, name) => {
    setSelectedTagId(id);
    say(id === 'all' ? 'Filter: All tasks' : `Filter: #${name}`);
  };

  return (
    <div className="tag-nav-container border-b border-selected/40 bg-surface/30 select-none">
      {prefixActive && (
        <div className="px-4 py-1 bg-accent/20 border-b border-accent/40 flex items-center justify-between text-xs font-mono">
          <div className="flex items-center gap-2 text-accent">
            <span className="w-2 h-2 rounded-full bg-accent animate-ping" />
            <span className="font-bold">PREFIX MODE (Ctrl+b):</span>
            <span className="text-fg/90">Press 1-9 (0: All) tag, s tag picker, w workspace</span>
          </div>
          <span className="text-muted text-[11px]">Esc to cancel</span>
        </div>
      )}

      <div className="flex items-center justify-between px-3 py-1.5 gap-2 text-xs font-mono">
        <div
          ref={navContainerRef}
          className="flex items-center gap-1.5 flex-1 min-w-0 overflow-x-auto no-scrollbar scroll-smooth"
        >
          {/* Tab 1: All */}
          <button
            type="button"
            data-active={selectedTagId === 'all'}
            onClick={() => handleSelect('all', 'all')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 border scroll-mx-2 ${
              selectedTagId === 'all'
                ? 'bg-selected text-accent font-semibold border-accent/50 shadow-xs'
                : 'text-muted hover:text-fg hover:bg-selected/30 border-transparent'
            }`}
            title="All tasks (Alt+1 or Ctrl+b, 1)"
          >
            <kbd
              className={`px-1 py-0.2 rounded text-[10px] font-bold border ${
                selectedTagId === 'all'
                  ? 'bg-accent text-[#1a1b26] border-accent'
                  : 'bg-selected/60 text-muted/90 border-selected'
              }`}
            >
              1
            </kbd>
            <span>All</span>
            <span className="text-[10px] opacity-60">({allCount})</span>
          </button>

          {/* Tags 2..9 and beyond */}
          {activeTags.map((tag, idx) => {
            const isSelected = String(selectedTagId) === String(tag.id);
            const hotkeyNum = idx + 2 <= 9 ? idx + 2 : null;
            const tagTodosCount = tagCounts[tag.id] || 0;
            const tagColor = tag.color || '#7aa2f7';

            return (
              <button
                key={`tab-${tag.id}`}
                type="button"
                data-active={isSelected}
                onClick={() => handleSelect(tag.id, tag.name)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 border scroll-mx-2 ${
                  isSelected
                    ? 'bg-selected text-fg font-semibold border-accent/50 shadow-xs'
                    : 'text-muted hover:text-fg hover:bg-selected/30 border-transparent'
                }`}
                title={
                  hotkeyNum
                    ? `#${tag.name} (Alt+${hotkeyNum} or Ctrl+b, ${hotkeyNum})`
                    : `#${tag.name}`
                }
              >
                {hotkeyNum && (
                  <kbd
                    className={`px-1 py-0.2 rounded text-[10px] font-bold border ${
                      isSelected
                        ? 'bg-accent text-[#1a1b26] border-accent'
                        : 'bg-selected/60 text-muted/90 border-selected'
                    }`}
                  >
                    {hotkeyNum}
                  </kbd>
                )}
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: tagColor }}
                />
                <span style={isSelected ? { color: tagColor } : undefined}>
                  #{tag.name}
                </span>
                <span className="text-[10px] opacity-60">({tagTodosCount})</span>
              </button>
            );
          })}
        </div>

        {/* Manage Tags button */}
        <button
          type="button"
          onClick={() => openTagModal()}
          className="flex items-center gap-1.5 px-2 py-1 rounded border border-selected/70 bg-surface/70 hover:bg-selected/50 text-muted hover:text-accent font-mono text-[11px] transition-colors cursor-pointer shrink-0 ml-1"
          title="Manage Tags (T)"
        >
          <span>Tags</span>
          <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold text-[10px] border border-selected">
            T
          </kbd>
        </button>
      </div>
    </div>
  );
}
