import React, { useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';
import { Tag as TagIcon, Plus } from 'lucide-react';

export function TagNav() {
  const { activeTags, selectedTagId, setSelectedTagId, openTagModal } = useTodo();
  const navContainerRef = useRef(null);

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

  return (
    <div
      ref={navContainerRef}
      className="flex items-center gap-1.5 px-3 py-2 border-b border-selected/30 overflow-x-auto scrollbar-none select-none bg-surface/30 scroll-smooth"
    >
      <button
        type="button"
        data-active={selectedTagId === 'all'}
        onClick={() => setSelectedTagId('all')}
        className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium shrink-0 transition-all cursor-pointer scroll-mx-2 ${
          selectedTagId === 'all'
            ? 'bg-accent text-[#1a1b26] font-semibold shadow-xs'
            : 'bg-selected/40 text-muted hover:text-fg hover:bg-selected/70 border border-selected/50'
        }`}
      >
        #all
      </button>

      {activeTags.map((tag) => {
        const isSelected = String(tag.id) === String(selectedTagId);
        const tagColor = tag.color || '#7aa2f7';
        return (
          <button
            key={`nav-tag-${tag.id}`}
            type="button"
            data-active={isSelected}
            onClick={() => setSelectedTagId(isSelected ? 'all' : tag.id)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono shrink-0 transition-all border cursor-pointer scroll-mx-2 ${
              isSelected
                ? 'font-semibold shadow-xs'
                : 'opacity-85 hover:opacity-100'
            }`}
            style={{
              backgroundColor: isSelected ? tagColor : `${tagColor}15`,
              color: isSelected ? '#1a1b26' : tagColor,
              borderColor: isSelected ? tagColor : `${tagColor}40`,
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: isSelected ? '#1a1b26' : tagColor }}
            />
            #{tag.name}
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => openTagModal()}
        title="Manage Tags (T)"
        className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-mono text-muted/70 hover:text-accent hover:bg-selected/30 border border-dashed border-selected/60 shrink-0 ml-auto transition-colors cursor-pointer"
      >
        <Plus className="w-3 h-3" />
        <span>Tag</span>
      </button>
    </div>
  );
}
