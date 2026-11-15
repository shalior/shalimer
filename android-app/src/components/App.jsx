import React, { useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';
import { Header } from './Header';
import { TagNav } from './TagNav';
import { TodoList } from './TodoList';
import { FloatingActionBar } from './FloatingActionBar';
import { PromptModal } from './PromptModal';
import { ItemActionSheet } from './ItemActionSheet';
import { DescriptionModal } from './DescriptionModal';
import { TagModal } from './TagModal';
import { ConfigModal } from './ConfigModal';
import { WorkspaceModal } from './WorkspaceModal';
import { HelpModal } from './HelpModal';
import { PasteConfirmModal } from './PasteConfirmModal';
import { BreakdownModal } from './BreakdownModal';
import { ToastNotification } from './ToastNotification';
import { parseMultilineTodos } from '../utils/markdown';

export function App() {
  const context = useTodo();
  const latestRef = useRef(context);
  latestRef.current = context;

  useEffect(() => {
    function handleKeyDown(e) {
      const ctx = latestRef.current;
      const {
        configModal: cfgModal,
        mode: curMode,
        helpOpen: isHelpOpen,
        actionSheet: curSheet,
        descModal: curDesc,
        tagModal: curTag,
        pasteModal: curPaste,
        breakdownModal: curBreakdown,
        visibleRows: rows,
        selected: selIdx,
        current: curItem,
        pendingDRef: pDRef,
        todos: allTodos,
        filter: curFilter,
      } = ctx;

      // Handle Escape for any open modal
      if (
        cfgModal.open ||
        ctx.workspaceModalOpen ||
        isHelpOpen ||
        curSheet?.open ||
        curDesc?.open ||
        curTag?.open ||
        curPaste?.open ||
        curBreakdown?.open
      ) {
        if (e.key === 'Escape') {
          if (!cfgModal.open || ctx.configState?.exists) {
            ctx.closeAllOverlays();
          }
          e.preventDefault();
        }
        return;
      }

      // If text prompt modal is open, let it handle keys
      if (curMode !== 'normal') {
        if (e.key === 'Escape') {
          ctx.closePrompt();
          e.preventDefault();
        }
        return;
      }

      // Don't intercept if a form control has focus
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')
      ) {
        return;
      }

      // Alt+0..9 tag navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        const num = parseInt(e.key, 10);
        if (num === 0 || num === 1) {
          ctx.setSelectedTagId('all');
        } else {
          const targetTag = ctx.activeTags[num - 2];
          if (targetTag) ctx.setSelectedTagId(targetTag.id);
        }
        return;
      }

      // Ctrl+1..9 workspace jump
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        ctx.selectWorkspaceBySlot(parseInt(e.key, 10));
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const item = curItem;
      const count = rows.length;
      const wasD = pDRef.current;
      pDRef.current = false;

      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          ctx.setSelected((prev) => Math.min(prev + 1, count - 1));
          break;
        case 'k':
        case 'ArrowUp':
          ctx.setSelected((prev) => Math.max(prev - 1, 0));
          break;
        case 'g':
          ctx.setSelected(0);
          break;
        case 'G':
          ctx.setSelected(count - 1);
          break;
        case 'a':
          ctx.openPrompt('add', '', 'New todo');
          break;
        case 's':
          if (item) {
            ctx.openPrompt('add-subtask', '', `New subtask for "${item.todo.title}"`, item);
          }
          break;
        case 'z':
        case 'Tab':
          ctx.toggleCollapse();
          break;
        case 'Z':
          ctx.toggleAllCollapse();
          break;
        case 'o':
          if (item) {
            ctx.openPrompt('add-below', '', 'New todo below', item);
          } else {
            ctx.openPrompt('add', '', 'New todo');
          }
          break;
        case 'O':
          if (item) {
            ctx.openPrompt('add-above', '', 'New todo above', item);
          } else {
            ctx.openPrompt('add', '', 'New todo');
          }
          break;
        case 'e':
        case 'Enter':
          if (item?.kind === 'todo') {
            ctx.openPrompt('edit', item.todo.title, 'Edit todo', item);
          } else if (item?.kind === 'subtask') {
            ctx.openPrompt('edit-subtask', item.subtask.title, 'Edit subtask', item);
          }
          break;
        case 'x':
        case ' ':
          if (item?.kind === 'todo') {
            ctx.run(null, () => ctx.toggle(item.todo));
          } else if (item?.kind === 'subtask') {
            ctx.run(null, () => ctx.toggleSubtask(item.subtask));
          }
          break;
        case 'y':
          if (item?.kind === 'subtask') {
            ctx.copySubtask(item.subtask);
          } else if (item) {
            ctx.copyTodo(item.todo);
          }
          break;
        case 'Y':
          if (item) {
            ctx.copyTodo(item.todo, true);
          }
          break;
        case 'd':
          if (wasD && item) {
            if (item.kind === 'todo') {
              ctx.run(null, () => ctx.remove(item.todo));
            } else if (item.kind === 'subtask') {
              ctx.run(null, () => ctx.removeSubtask(item.subtask));
            }
          } else {
            pDRef.current = true;
          }
          break;
        case 'J':
          if (item?.kind === 'todo') {
            ctx.run(null, () => ctx.move(item.todo, 1));
          } else if (item?.kind === 'subtask') {
            ctx.run(null, () => ctx.moveSubtask(item.todo, item.subtask, 1));
          }
          break;
        case 'K':
          if (item?.kind === 'todo') {
            ctx.run(null, () => ctx.move(item.todo, -1));
          } else if (item?.kind === 'subtask') {
            ctx.run(null, () => ctx.moveSubtask(item.todo, item.subtask, -1));
          }
          break;
        case 'u':
          ctx.run(null, ctx.undo);
          break;
        case '/':
          ctx.openPrompt('filter', curFilter, 'Search tasks…');
          break;
        case 'h':
          ctx.setHideDone((prev) => !prev);
          break;
        case 'r':
          ctx.run('Asking AI to prioritise…', ctx.aiReorder);
          break;
        case 'R':
          ctx.refreshData();
          break;
        case 'f':
          if (item?.kind === 'todo') {
            ctx.run('Fixing grammar…', () => ctx.aiFix(item.todo));
          } else if (item?.kind === 'subtask') {
            ctx.run('Fixing grammar…', () => ctx.aiFixSubtask(item.subtask));
          }
          break;
        case 'F':
          ctx.run('Fixing grammar…', () => ctx.aiFix());
          break;
        case 'B':
          if (item?.todo) {
            ctx.openBreakdownModal(item.todo);
          }
          break;
        case 't':
        case 'T':
          if (item?.kind === 'todo') {
            ctx.openTagModal(item.todo.id);
          } else {
            ctx.openTagModal();
          }
          break;
        case 'n':
        case 'm':
          if (item?.kind === 'todo') {
            ctx.openDescModal(item.todo, 'todo');
          } else if (item?.kind === 'subtask') {
            ctx.openDescModal(item.subtask, 'subtask');
          }
          break;
        case 'c':
          ctx.openConfigModal();
          break;
        case 'w':
          ctx.openWorkspaceModal();
          break;
        case '[':
          ctx.cycleWorkspace(-1);
          break;
        case ']':
          ctx.cycleWorkspace(1);
          break;
        case '?':
          ctx.setHelpOpen(true);
          break;
        case 'Escape':
          if (curFilter) {
            ctx.setFilter('');
          }
          break;
        default:
          return;
      }
      e.preventDefault();
    }

    function handleDocPaste(e) {
      const ctx = latestRef.current;
      if (
        ctx.configModal?.open ||
        ctx.workspaceModalOpen ||
        ctx.descModal?.open ||
        ctx.tagModal?.open ||
        ctx.pasteModal?.open ||
        ctx.breakdownModal?.open ||
        ctx.helpOpen ||
        ctx.actionSheet?.open
      ) {
        return;
      }

      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT')
      ) {
        return;
      }

      const text = e.clipboardData?.getData('text/plain') || '';
      const items = parseMultilineTodos(text);
      if (items.length > 1) {
        e.preventDefault();
        ctx.openPasteModal({
          items,
          targetKind: 'todo',
        });
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('paste', handleDocPaste);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('paste', handleDocPaste);
    };
  }, []);

  return (
    <div className="flex flex-col h-full w-full bg-[#1a1b26] text-[#c0caf5] overflow-hidden select-none">
      <Header />
      <TagNav />
      <TodoList />
      <FloatingActionBar />

      {/* Modals & Drawers */}
      <PromptModal />
      <ItemActionSheet />
      <DescriptionModal />
      <TagModal />
      <WorkspaceModal />
      <ConfigModal />
      <HelpModal />
      <PasteConfirmModal />
      <BreakdownModal />
      <ToastNotification />
    </div>
  );
}
