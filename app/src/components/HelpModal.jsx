import React from 'react';
import { useTodo } from '../context/TodoContext';

export function HelpModal() {
  const { helpOpen, mcpCommand } = useTodo();

  if (!helpOpen) return null;

  return (
    <div
      id="help"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      className="fixed inset-4 sm:inset-8 p-6 bg-bg/95 backdrop-blur-md border border-muted/50 rounded-lg shadow-2xl overflow-y-auto z-50 font-mono text-sm max-w-2xl mx-auto flex flex-col justify-between"
    >
      <div>
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-selected/80">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-accent"></span>
            <h2 id="help-title" className="m-0 text-base font-semibold text-accent tracking-wide uppercase">
              Keys
            </h2>
          </div>
          <span className="text-xs text-muted flex items-center gap-1.5 select-none">
            press <kbd className="px-1.5 py-0.5 rounded bg-selected border border-selected text-accent font-semibold text-[11px]">Esc</kbd> or <kbd className="px-1.5 py-0.5 rounded bg-selected border border-selected text-accent font-semibold text-[11px]">?</kbd> to close
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 text-xs">
          <div>
            <div className="text-accent font-semibold uppercase tracking-wider text-[11px] mb-2 border-b border-selected/40 pb-1">
              Navigation & Selection
            </div>
            <dl className="grid grid-cols-[7.5em_1fr] gap-x-2 gap-y-1.5 m-0">
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">j</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">k</kbd></dt>
              <dd className="m-0 text-fg/90">Move down / up (extends Visual)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">g</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">G</kbd></dt>
              <dd className="m-0 text-fg/90">Top / bottom</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">J</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">K</kbd></dt>
              <dd className="m-0 text-fg/90">Move item down / up</dd>
              <dt><kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">v</kbd> / <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">V</kbd></dt>
              <dd className="m-0 text-fg/90">Visual multi-select / select all</dd>
              <dt><kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Shift+Click</kbd></dt>
              <dd className="m-0 text-fg/90">Range select todos</dd>
              <dt><kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Alt+0..9</kbd></dt>
              <dd className="m-0 text-fg/90">Switch tag (0/1: All)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Ctrl+b</kbd></dt>
              <dd className="m-0 text-fg/90">Prefix: 0-9/s tag, w workspace</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">w</kbd></dt>
              <dd className="m-0 text-fg/90">Switch workspace (backend)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">[</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">]</kbd></dt>
              <dd className="m-0 text-fg/90">Prev / next workspace</dd>
              <dt><kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Ctrl+1..9</kbd></dt>
              <dd className="m-0 text-fg/90">Jump to workspace 1..9</dd>
            </dl>
          </div>

          <div>
            <div className="text-accent font-semibold uppercase tracking-wider text-[11px] mb-2 border-b border-selected/40 pb-1">
              Actions
            </div>
            <dl className="grid grid-cols-[7.5em_1fr] gap-x-2 gap-y-1.5 m-0">
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">a</kbd></dt>
              <dd className="m-0 text-fg/90">Add todo (supports inline #tag)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">o</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">O</kbd></dt>
              <dd className="m-0 text-fg/90">Add todo below / above</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">s</kbd></dt>
              <dd className="m-0 text-fg/90">Add subtask</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">z</kbd>, <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Tab</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Z</kbd></dt>
              <dd className="m-0 text-fg/90">Collapse subtasks/files (one/all)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">t</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">T</kbd></dt>
              <dd className="m-0 text-fg/90">Tag task (batch in Visual) / Manage</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">n</kbd>, <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">m</kbd></dt>
              <dd className="m-0 text-fg/90">Notes / interactive MD checklist</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">e</kbd>, <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Enter</kbd></dt>
              <dd className="m-0 text-fg/90">Edit in prompt / open file</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">E</kbd>, <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">DblClick</kbd></dt>
              <dd className="m-0 text-fg/90">Inline quick edit</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">x</kbd>, <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Space</kbd></dt>
              <dd className="m-0 text-fg/90">Toggle done (batch in Visual)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">y</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Y</kbd></dt>
              <dd className="m-0 text-fg/90">Copy item / with subtasks</dd>
              <dt><kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Ctrl+v</kbd></dt>
              <dd className="m-0 text-fg/90">Paste (multiline items)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">dd</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">DD</kbd></dt>
              <dd className="m-0 text-fg/90">Delete item (batch) / Clear done</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">u</kbd></dt>
              <dd className="m-0 text-fg/90">Undo change</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">R</kbd></dt>
              <dd className="m-0 text-fg/90">Refresh data</dd>
            </dl>
          </div>

          <div>
            <div className="text-accent font-semibold uppercase tracking-wider text-[11px] mb-2 border-b border-selected/40 pb-1">
              Documents & Search
            </div>
            <dl className="grid grid-cols-[7.5em_1fr] gap-x-2 gap-y-1.5 m-0">
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">p</kbd></dt>
              <dd className="m-0 text-fg/90">Attach document</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Enter</kbd></dt>
              <dd className="m-0 text-fg/90">Open document</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">/</kbd></dt>
              <dd className="m-0 text-fg/90">Filter (#tag, is:*, has:*)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">h</kbd></dt>
              <dd className="m-0 text-fg/90">Hide / show done</dd>
            </dl>
          </div>

          <div>
            <div className="text-accent font-semibold uppercase tracking-wider text-[11px] mb-2 border-b border-selected/40 pb-1">
              AI, Palette & Window
            </div>
            <dl className="grid grid-cols-[7.5em_1fr] gap-x-2 gap-y-1.5 m-0">
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">:</kbd>, <kbd className="px-1 py-0.2 rounded bg-selected text-accent font-semibold">Ctrl+k</kbd></dt>
              <dd className="m-0 text-fg/90">Command Palette (themes, AI)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">r</kbd></dt>
              <dd className="m-0 text-fg/90">AI: reorder priority (rank deltas)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">B</kbd></dt>
              <dd className="m-0 text-fg/90">AI: break down into subtasks</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">f</kbd> / <kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">F</kbd></dt>
              <dd className="m-0 text-fg/90">AI: fix grammar (one/batch/all)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">P</kbd></dt>
              <dd className="m-0 text-fg/90">Pin window always-on-top</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">c</kbd></dt>
              <dd className="m-0 text-fg/90">Settings (theme, density, AI)</dd>
              <dt><kbd className="px-1.5 py-0.2 rounded bg-selected text-accent font-semibold">Esc</kbd></dt>
              <dd className="m-0 text-fg/90">Exit Visual / clear filter / close</dd>
            </dl>
          </div>
        </div>
      </div>

      <div className="mt-6 pt-3 border-t border-selected/60 flex items-center justify-between text-xs text-muted">
        <p id="mcp" className="m-0 font-mono text-[11px] break-all">
          <span className="text-accent font-medium">MCP server (stdio):</span> {mcpCommand}
        </p>
      </div>
    </div>
  );
}
