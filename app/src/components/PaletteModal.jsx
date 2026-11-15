import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useTodo } from '../context/TodoContext';
import { THEME_PRESETS } from '../utils/themes';

function fuzzyScore(query, text) {
  if (!query) return 1;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx !== -1) return 100 - idx;
  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += 5;
      qi++;
    }
  }
  return qi === q.length ? score : 0;
}

export function PaletteModal() {
  const {
    paletteOpen,
    closePalette,
    activeTags,
    selectedTagId,
    setSelectedTagId,
    filter,
    setFilter,
    setSelected,
    hideDone,
    setHideDone,
    doneSortOrder,
    setDoneSortOrder,
    density,
    setDensity,
    theme,
    setTheme,
    alwaysOnTop,
    toggleAlwaysOnTop,
    current,
    matchingDoneTodos,
    clearCompleted,
    openBreakdownModal,
    aiReorder,
    aiFix,
    todos,
    runAutoTag,
    exportVisibleMarkdown,
    selectAllVisibleVisual,
    openTagModal,
    openConfigModal,
    openWorkspaceModal,
    workspaces,
    activeWorkspaceId,
    switchWorkspace,
    cycleWorkspace,
    setHelpOpen,
    run,
    say,
  } = useTodo();

  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const previousFocusRef = useRef(null);
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    if (paletteOpen) {
      previousFocusRef.current = document.activeElement;
      setQuery('');
      setHighlightIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
      previousFocusRef.current.focus?.();
      previousFocusRef.current = null;
    }
  }, [paletteOpen]);

  const allCommands = useMemo(() => {
    if (!paletteOpen) return [];
    const cmds = [
      // Filters & Tags
      {
        id: 'tag-all',
        category: 'Tag',
        label: 'Switch tag: All tasks',
        hint: selectedTagId === 'all' ? 'active' : 'Alt+1',
        keywords: 'all tasks clear tag switch',
        action: () => {
          setSelectedTagId('all');
          setSelected(0);
          say('Filter: All tasks');
        },
      },
      ...activeTags.map((tag, idx) => ({
        id: `tag-${tag.id}`,
        category: 'Tag',
        label: `Switch tag: #${tag.name}`,
        color: tag.color,
        hint: selectedTagId === tag.id ? 'active' : idx + 2 <= 9 ? `Alt+${idx + 2}` : '',
        keywords: `tag #${tag.name} switch filter`,
        action: () => {
          setSelectedTagId(tag.id);
          setSelected(0);
          say(`Filter: #${tag.name}`);
        },
      })),
      {
        id: 'filter-untagged',
        category: 'Filter',
        label: 'Filter: Untagged tasks (is:untagged)',
        hint: '/',
        keywords: 'untagged filter is:untagged',
        action: () => {
          setFilter('is:untagged');
          setSelected(0);
        },
      },
      {
        id: 'filter-notes',
        category: 'Filter',
        label: 'Filter: Has notes (has:notes)',
        hint: '/',
        keywords: 'notes markdown filter has:notes',
        action: () => {
          setFilter('has:notes');
          setSelected(0);
        },
      },
      {
        id: 'filter-subtasks',
        category: 'Filter',
        label: 'Filter: Has subtasks (has:subtasks)',
        hint: '/',
        keywords: 'subtasks filter has:subtasks',
        action: () => {
          setFilter('has:subtasks');
          setSelected(0);
        },
      },
      {
        id: 'filter-files',
        category: 'Filter',
        label: 'Filter: Has attachments (has:files)',
        hint: '/',
        keywords: 'files attachments filter has:files',
        action: () => {
          setFilter('has:files');
          setSelected(0);
        },
      },
      {
        id: 'filter-done',
        category: 'Filter',
        label: 'Filter: Completed tasks (is:done)',
        hint: '/',
        keywords: 'completed done filter is:done',
        action: () => {
          setFilter('is:done');
          setSelected(0);
        },
      },
      ...(filter
        ? [
            {
              id: 'filter-clear',
              category: 'Filter',
              label: `Clear active filter ("${filter}")`,
              hint: 'Esc',
              keywords: 'clear reset filter',
              action: () => setFilter(''),
            },
          ]
        : []),

      // AI & Bulk Actions
      {
        id: 'ai-breakdown',
        category: 'AI',
        label: 'AI: Break down selected task',
        hint: 'B',
        keywords: 'ai breakdown subtasks split plan',
        action: () => {
          const target = currentRef.current?.todo;
          if (target) openBreakdownModal(target);
          else say('Select a task first to break down');
        },
      },
      {
        id: 'ai-prioritize',
        category: 'AI',
        label: 'AI: Prioritize open tasks',
        hint: 'r',
        keywords: 'ai reorder priority rank',
        action: () => run('Asking AI to prioritise…', aiReorder),
      },
      {
        id: 'ai-fix-all',
        category: 'AI',
        label: 'AI: Fix grammar (all open tasks)',
        hint: 'F',
        keywords: 'ai fix grammar spelling',
        action: () => {
          const openTodos = todos.filter((t) => !t.done);
          run(openTodos.length ? `Fixing grammar (0/${openTodos.length})…` : 'Fixing grammar…', () =>
            aiFix(openTodos, {
              onProgress: (d, t) => say(`Fixing grammar (${d}/${t})…`),
            })
          );
        },
      },
      {
        id: 'ai-auto-tag',
        category: 'AI',
        label: 'AI: Auto-tag untagged open tasks',
        hint: '',
        keywords: 'ai autotag auto-tag categorize tags',
        action: () => run('Asking AI to categorize untagged tasks…', runAutoTag),
      },
      {
        id: 'visual-select-all',
        category: 'Bulk',
        label: 'Visual mode: Select all visible tasks',
        hint: 'V',
        keywords: 'visual select all batch multi',
        action: () => selectAllVisibleVisual(),
      },
      {
        id: 'clear-completed',
        category: 'Bulk',
        label: `Clear completed tasks (${matchingDoneTodos.length})`,
        hint: 'D D',
        keywords: 'clear delete completed done archive',
        action: () => run(null, () => clearCompleted(matchingDoneTodos)),
      },
      {
        id: 'export-markdown',
        category: 'Bulk',
        label: 'Export visible list to clipboard (Markdown)',
        hint: '',
        keywords: 'export markdown copy checklist clipboard',
        action: () => exportVisibleMarkdown(),
      },

      // View & Window
      {
        id: 'sort-done-recent',
        category: 'View',
        label: 'Sort completed: Newest completed first',
        hint: doneSortOrder === 'recent' ? '✓' : '',
        keywords: 'sort completed done recent newest time',
        action: () => {
          setDoneSortOrder('recent');
          say('Sort completed: Newest first');
        },
      },
      {
        id: 'sort-done-oldest',
        category: 'View',
        label: 'Sort completed: Oldest completed first',
        hint: doneSortOrder === 'oldest' ? '✓' : '',
        keywords: 'sort completed done oldest first chronological time',
        action: () => {
          setDoneSortOrder('oldest');
          say('Sort completed: Oldest first');
        },
      },
      {
        id: 'sort-done-position',
        category: 'View',
        label: 'Sort completed: Original list order',
        hint: doneSortOrder === 'position' ? '✓' : '',
        keywords: 'sort completed done original position order',
        action: () => {
          setDoneSortOrder('position');
          say('Sort completed: Original order');
        },
      },
      {
        id: 'sort-done-alpha',
        category: 'View',
        label: 'Sort completed: Alphabetical (A–Z)',
        hint: doneSortOrder === 'alpha' ? '✓' : '',
        keywords: 'sort completed done alpha alphabetical title a-z',
        action: () => {
          setDoneSortOrder('alpha');
          say('Sort completed: Alphabetical (A–Z)');
        },
      },
      {
        id: 'view-hide-done',
        category: 'View',
        label: hideDone ? 'View: Show completed tasks' : 'View: Hide completed tasks',
        hint: 'h',
        keywords: 'hide show done completed toggle',
        action: () => setHideDone((prev) => !prev),
      },
      {
        id: 'view-density',
        category: 'View',
        label: density === 'compact' ? 'Density: Switch to Comfortable' : 'Density: Switch to Compact',
        hint: density,
        keywords: 'density compact comfortable spacing',
        action: () => {
          const next = density === 'compact' ? 'comfortable' : 'compact';
          setDensity(next);
          say(`Density: ${next}`);
        },
      },
      {
        id: 'window-pin',
        category: 'Window',
        label: alwaysOnTop ? 'Window: Unpin Always-on-Top' : 'Window: Pin Always-on-Top',
        hint: 'P',
        keywords: 'pin always on top float hyprland window',
        action: () => toggleAlwaysOnTop(),
      },
      ...THEME_PRESETS.map((preset) => ({
        id: `theme-${preset.id}`,
        category: 'Theme',
        label: `Theme: ${preset.name}`,
        color: preset.palette['--accent'],
        hint: theme === preset.id ? 'active' : '',
        keywords: `theme color palette ${preset.id} ${preset.name}`,
        action: () => {
          setTheme(preset.id);
          say(`Theme: ${preset.name}`);
        },
      })),
      {
        id: 'workspace-switcher',
        category: 'Workspace',
        label: 'Workspace: Switch workspace…',
        hint: 'w',
        keywords: 'workspace backend server switch',
        action: () => openWorkspaceModal(),
      },
      ...(workspaces.length > 1
        ? [
            {
              id: 'workspace-next',
              category: 'Workspace',
              label: 'Workspace: Next workspace',
              hint: ']',
              keywords: 'workspace next cycle backend',
              action: () => cycleWorkspace(1),
            },
            {
              id: 'workspace-prev',
              category: 'Workspace',
              label: 'Workspace: Previous workspace',
              hint: '[',
              keywords: 'workspace previous prev cycle backend',
              action: () => cycleWorkspace(-1),
            },
          ]
        : []),
      ...workspaces.map((ws, idx) => ({
        id: `workspace-${ws.id}`,
        category: 'Workspace',
        label: `Workspace: ${ws.name}`,
        hint:
          ws.id === activeWorkspaceId
            ? 'active'
            : idx < 9
              ? `Ctrl+${idx + 1}`
              : '',
        keywords: `workspace backend ${ws.name} ${ws.baseUrl || ''}`,
        action: () => switchWorkspace(ws.id),
      })),
      {
        id: 'open-tags',
        category: 'Manage',
        label: 'Manage tags',
        hint: 'T',
        keywords: 'tags manage create color',
        action: () => openTagModal(),
      },
      {
        id: 'open-config',
        category: 'Manage',
        label: 'Settings & Config',
        hint: 'c',
        keywords: 'settings config preferences backend ai proxy',
        action: () => openConfigModal(),
      },
      {
        id: 'open-help',
        category: 'Manage',
        label: 'Keyboard shortcuts & Help',
        hint: '?',
        keywords: 'help keys shortcuts',
        action: () => setHelpOpen(true),
      },
    ];
    return cmds;
  }, [
    paletteOpen,
    activeTags,
    selectedTagId,
    filter,
    matchingDoneTodos,
    todos,
    hideDone,
    density,
    theme,
    alwaysOnTop,
    openBreakdownModal,
    aiReorder,
    aiFix,
    runAutoTag,
    exportVisibleMarkdown,
    selectAllVisibleVisual,
    clearCompleted,
    setSelectedTagId,
    setSelected,
    setFilter,
    setHideDone,
    setDensity,
    setTheme,
    toggleAlwaysOnTop,
    openTagModal,
    openConfigModal,
    openWorkspaceModal,
    workspaces,
    activeWorkspaceId,
    switchWorkspace,
    cycleWorkspace,
    setHelpOpen,
    run,
    say,
  ]);

  const filtered = useMemo(() => {
    if (!paletteOpen) return [];
    const q = query.trim();
    if (!q) return allCommands;
    return allCommands
      .map((cmd) => ({
        cmd,
        score: Math.max(fuzzyScore(q, cmd.label), fuzzyScore(q, `${cmd.category} ${cmd.keywords}`)),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.cmd);
  }, [allCommands, query, paletteOpen]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  useEffect(() => {
    if (!paletteOpen) return;
    const activeEl = listRef.current?.querySelector(`[data-palette-idx="${highlightIdx}"]`);
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [highlightIdx, paletteOpen]);

  if (!paletteOpen) return null;

  const execute = (cmd) => {
    if (!cmd) return;
    closePalette();
    cmd.action();
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePalette();
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'j' || e.key === 'n'))) {
      e.preventDefault();
      e.stopPropagation();
      if (filtered.length > 0) setHighlightIdx((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'k' || e.key === 'p'))) {
      e.preventDefault();
      e.stopPropagation();
      if (filtered.length > 0) setHighlightIdx((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      execute(filtered[highlightIdx]);
    }
  };

  return (
    <div
      id="palette-modal-backdrop"
      className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4 z-50 font-mono"
      onClick={(e) => {
        if (e.target === e.currentTarget) closePalette();
      }}
    >
      <div
        id="palette-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="palette-title"
        className="w-full max-w-lg bg-surface border border-selected/90 rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[68vh]"
      >
        <h2 id="palette-title" className="sr-only">
          Command Palette
        </h2>

        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-selected/70 bg-bg/70">
          <span className="text-accent font-bold text-sm select-none">:</span>
          <input
            id="palette-input"
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Run command, switch tag, filter, or theme…"
            autoComplete="off"
            spellCheck={false}
            className="flex-1 bg-transparent text-fg placeholder:text-muted/60 text-sm outline-none border-0 font-mono"
          />
          <span className="text-[11px] text-muted select-none shrink-0">
            {filtered.length} {filtered.length === 1 ? 'action' : 'actions'}
          </span>
        </div>

        <ul
          ref={listRef}
          role="listbox"
          className="list-none m-0 p-1.5 overflow-y-auto flex-1 space-y-0.5"
        >
          {filtered.length === 0 ? (
            <li className="py-6 text-center text-xs text-muted">
              No matching commands for &ldquo;{query}&rdquo;
            </li>
          ) : (
            filtered.map((cmd, idx) => {
              const isHighlighted = idx === highlightIdx;
              return (
                <li
                  key={cmd.id}
                  data-palette-idx={idx}
                  data-command-id={cmd.id}
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => execute(cmd)}
                  className={`flex items-center justify-between gap-3 px-2.5 py-1.5 rounded text-xs cursor-pointer transition-colors ${
                    isHighlighted
                      ? 'bg-selected text-fg'
                      : 'text-fg/85 hover:bg-selected/45'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.2 rounded bg-bg/80 border border-selected/70 text-[10px] text-accent/90 uppercase tracking-wider shrink-0">
                      {cmd.category}
                    </span>
                    {cmd.color && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: cmd.color }}
                      />
                    )}
                    <span className="truncate">{cmd.label}</span>
                  </div>
                  {cmd.hint && (
                    <kbd className="px-1.5 py-0.2 rounded bg-bg/80 border border-selected/70 text-[10px] text-muted shrink-0">
                      {cmd.hint}
                    </kbd>
                  )}
                </li>
              );
            })
          )}
        </ul>

        <div className="px-3.5 py-1.5 border-t border-selected/70 bg-bg/70 text-[11px] text-muted flex items-center justify-between select-none">
          <span>↑↓ navigate · ↵ run</span>
          <span>Esc close</span>
        </div>
      </div>
    </div>
  );
}
