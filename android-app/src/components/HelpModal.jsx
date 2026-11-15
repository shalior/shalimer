import React from 'react';
import { useTodo } from '../context/TodoContext';
import { X, HelpCircle, Smartphone, Keyboard } from 'lucide-react';

export function HelpModal() {
  const { helpOpen, setHelpOpen } = useTodo();
  if (!helpOpen) return null;

  return (
    <div
      onClick={() => setHelpOpen(false)}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-surface border border-selected/80 rounded-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-selected/40 bg-surface/50">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold text-fg font-mono">
              Controls & Keybindings
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            aria-label="Close help"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-muted hover:text-fg hover:bg-selected/40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs font-mono">
          {/* Touch Gestures Section */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-accent font-semibold">
              <Smartphone className="w-4 h-4" />
              <span>Touch Gestures</span>
            </div>

            <dl className="grid grid-cols-1 gap-2 bg-surface-card/60 p-3 rounded-xl border border-selected/30 text-fg/90">
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Pull down list</dt>
                <dd className="text-muted text-right">Sync / refresh tasks</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Search bar / chips</dt>
                <dd className="text-muted text-right">Live filter (#tag, is:untagged, has:*)</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Reorder toggle (⇅)</dt>
                <dd className="text-muted text-right">Drag handles or ↑↓ subtasks in sheet</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Tap row</dt>
                <dd className="text-muted text-right">Action sheet (edit, tags, AI breakdown, notes)</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Swipe left on todo</dt>
                <dd className="text-muted text-right">Quick actions (Done, Copy, Sub, Del)</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Swipe left on subtask</dt>
                <dd className="text-muted text-right">Quick actions (Done, Copy, Del)</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Notes modal</dt>
                <dd className="text-muted text-right">Tap checklists to toggle or Copy MD</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Tap checkbox [ ]</dt>
                <dd className="text-muted text-right">Toggle open / done</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1 border-b border-selected/30">
                <dt>Tap fold badge [1/3]</dt>
                <dd className="text-muted text-right">Expand / collapse subtasks</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-1">
                <dt>Floating (+) / AI (✦)</dt>
                <dd className="text-muted text-right">Add (#tag inline), prioritize, breakdown, auto-tag</dd>
              </div>
            </dl>
          </div>

          {/* Hardware Keyboard Shortcuts */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-accent font-semibold">
              <Keyboard className="w-4 h-4" />
              <span>Keyboard Shortcuts (Bluetooth / Hardware)</span>
            </div>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 bg-surface-card/60 p-3 rounded-xl border border-selected/30">
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Down / Up</dt>
                <dd className="text-accent font-semibold">j / k</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Top / Bottom</dt>
                <dd className="text-accent font-semibold">g / G</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Toggle done</dt>
                <dd className="text-accent font-semibold">x / Space</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Add todo (+ #tag)</dt>
                <dd className="text-accent font-semibold">a</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Add below / above</dt>
                <dd className="text-accent font-semibold">o / O</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Add subtask</dt>
                <dd className="text-accent font-semibold">s</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Edit title</dt>
                <dd className="text-accent font-semibold">e / Enter</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Delete item</dt>
                <dd className="text-accent font-semibold">d d</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Move down / up</dt>
                <dd className="text-accent font-semibold">J / K</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Copy / Copy tree</dt>
                <dd className="text-accent font-semibold">y / Y</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Fold subtasks</dt>
                <dd className="text-accent font-semibold">z / Z</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Notes (MD)</dt>
                <dd className="text-accent font-semibold">n / m</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Manage tags</dt>
                <dd className="text-accent font-semibold">t / T</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Switch tag</dt>
                <dd className="text-accent font-semibold">Alt+0..9</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Switch workspace</dt>
                <dd className="text-accent font-semibold">w · Ctrl+1..9</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Cycle workspace</dt>
                <dd className="text-accent font-semibold">[ / ]</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">AI prioritize</dt>
                <dd className="text-accent font-semibold">r</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">AI break down</dt>
                <dd className="text-accent font-semibold">B</dd>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">AI fix grammar</dt>
                <dd className="text-accent font-semibold">f / F</dd>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-selected/30">
                <dt className="text-fg/90">Undo / Refresh</dt>
                <dd className="text-accent font-semibold">u · R</dd>
              </div>

              <div className="flex items-center justify-between py-1">
                <dt className="text-fg/90">Filter / Hide done</dt>
                <dd className="text-accent font-semibold">/ · h</dd>
              </div>
              <div className="flex items-center justify-between py-1">
                <dt className="text-fg/90">Settings / Help</dt>
                <dd className="text-accent font-semibold">c · ?</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
