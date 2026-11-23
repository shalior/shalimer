import React, { useEffect, useRef, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';
import { Plus } from 'lucide-react';
import { useDragReorder } from '../hooks/useDragReorder';

const getTagId = (tag) => tag.id;
const getTagLabel = (tag) => `#${tag.name}`;

export function TagNav() {
  const { activeTags, selectedTagId, setSelectedTagId, openTagModal, reorderTags, run, say } = useTodo();
  const navContainerRef = useRef(null);

  const handleReorderTags = useCallback(
    (nextIds) => {
      run(null, () => reorderTags(nextIds));
    },
    [run, reorderTags]
  );

  const {
    armingId,
    draggingId,
    isDragging,
    liveMessage,
    registerItem,
    handlePointerDown,
    shouldSuppressClick,
  } = useDragReorder({
    items: activeTags,
    getId: getTagId,
    getLabel: getTagLabel,
    axis: 'horizontal',
    holdDelayMs: 180,
    touchHoldDelayMs: 220,
    dragDistancePx: 7,
    scrollContainerRef: navContainerRef,
    onReorder: handleReorderTags,
    onStatus: say,
  });

  // Scroll active tag into view whenever selection changes or tags update
  useEffect(() => {
    if (isDragging || !navContainerRef.current) return;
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
  }, [selectedTagId, activeTags, isDragging]);

  return (
    <div
      ref={navContainerRef}
      className="tag-reorder-list flex items-center gap-1.5 px-3 py-2 border-b border-selected/30 overflow-x-auto scrollbar-none select-none bg-surface/30"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>

      <button
        type="button"
        data-active={selectedTagId === 'all'}
        onClick={() => setSelectedTagId('all')}
        className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium shrink-0 transition-colors cursor-pointer scroll-mx-3 ${
          selectedTagId === 'all'
            ? 'bg-accent text-[#1a1b26] font-semibold shadow-xs'
            : 'bg-selected/40 text-muted hover:text-fg hover:bg-selected/70 border border-selected/50'
        }`}
      >
        #all
      </button>

      {activeTags.map((tag, idx) => {
        const isSelected = String(tag.id) === String(selectedTagId);
        const tagColor = tag.color || '#7aa2f7';
        const isArming = armingId === tag.id;
        const isTagDragging = draggingId === tag.id;

        return (
          <button
            key={`nav-tag-${tag.id}`}
            ref={registerItem(tag.id)}
            type="button"
            data-tag-id={tag.id}
            data-active={isSelected}
            data-arming={isArming ? 'true' : undefined}
            data-dragging={isTagDragging ? 'true' : undefined}
            onPointerDown={(e) => handlePointerDown(e, tag, idx)}
            onContextMenu={(e) => {
              if (isArming || isTagDragging) e.preventDefault();
            }}
            onClick={() => {
              if (shouldSuppressClick()) return;
              setSelectedTagId(isSelected ? 'all' : tag.id);
            }}
            className={`tag-reorder-item flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono shrink-0 transition-colors border cursor-pointer scroll-mx-3 ${
              isSelected
                ? 'font-semibold shadow-xs'
                : 'opacity-85 hover:opacity-100'
            }`}
            style={{
              '--tag-color': tagColor,
              '--hold-delay': '220ms',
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
