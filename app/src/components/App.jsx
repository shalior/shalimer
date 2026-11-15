import React, { useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';
import { Header } from './Header';
import { TagNav } from './TagNav';
import { TodoList } from './TodoList';
import { Footer } from './Footer';
import { HelpModal } from './HelpModal';
import { ConfigModal } from './ConfigModal';
import { TagModal } from './TagModal';
import { TagPickerModal } from './TagPickerModal';
import { PasteConfirmModal } from './PasteConfirmModal';
import { DescriptionModal } from './DescriptionModal';
import { BreakdownModal } from './BreakdownModal';
import { PaletteModal } from './PaletteModal';
import { WorkspaceModal } from './WorkspaceModal';
import { parseMultilineTodos, formatChecklist } from '../utils/markdown';

export function App() {
  const context = useTodo();
  // Keep latest context reference for stable global keydown listener
  const latestRef = useRef(context);
  latestRef.current = context;

  useEffect(() => {
    function handleKeyDown(e) {
      const ctx = latestRef.current;
      const {
        configModal: cfgModal,
        mode: curMode,
        helpOpen: isHelpOpen,
        visibleRows: rows,
        selected: selIdx,
        current: curItem,
        pendingDRef: pDRef,
        attachments: attsMap,
        todos: allTodos,
        filter: curFilter,
      } = ctx;

      if (cfgModal.open) {
        if (e.key === 'Escape') {
          ctx.closeConfigModal();
          e.preventDefault();
        }
        return;
      }

      if (ctx.descModal?.open) {
        if (e.key === 'Escape') {
          ctx.closeDescModal();
          e.preventDefault();
        }
        return;
      }

      if (ctx.tagPickerOpen) {
        if (e.key === 'Escape') {
          ctx.closeTagPicker();
          e.preventDefault();
        }
        return;
      }

      if (ctx.workspaceModalOpen) {
        if (e.key === 'Escape') {
          ctx.closeWorkspaceModal();
          e.preventDefault();
        }
        return;
      }

      if (ctx.pasteModal?.open) {
        if (e.key === 'Escape') {
          ctx.closePasteModal();
          e.preventDefault();
        }
        return;
      }

      if (ctx.tagModal.open) {
        if (e.key === 'Escape') {
          ctx.closeTagModal();
          e.preventDefault();
        }
        return;
      }

      if (ctx.paletteOpen || ctx.breakdownModal?.open) {
        return;
      }

      if (isHelpOpen) {
        if (e.key === 'Escape' || e.key === '?' || e.key === 'q') {
          ctx.setHelpOpen(false);
        }
        e.preventDefault();
        return;
      }

      // Alt+0..9 tag navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        ctx.selectTagBySlot(parseInt(e.key, 10));
        return;
      }

      const activeEl = document.activeElement;
      const activeTagName = activeEl && !activeEl.hidden ? activeEl.tagName : '';
      const isNormalInputIdle =
        curMode === 'normal' &&
        !ctx.inlineEdit &&
        activeTagName !== 'INPUT' &&
        activeTagName !== 'TEXTAREA' &&
        activeTagName !== 'SELECT';

      // Ctrl+1..9 workspace direct jump
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key >= '1' && e.key <= '9' && isNormalInputIdle) {
        e.preventDefault();
        ctx.selectWorkspaceBySlot(parseInt(e.key, 10));
        return;
      }

      // Command Palette shortcut Ctrl+k
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'k' && isNormalInputIdle) {
        e.preventDefault();
        ctx.openPalette();
        return;
      }

      // Tmux-style prefix Ctrl+b
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        ctx.setPrefixActive(true);
        ctx.say('PREFIX (Ctrl+b): 1-9/0 tag, s tag picker, w workspace');
        return;
      }

      // Handle keypress after Ctrl+b prefix
      if (ctx.prefixActive) {
        if (e.key >= '0' && e.key <= '9') {
          e.preventDefault();
          ctx.setPrefixActive(false);
          ctx.selectTagBySlot(parseInt(e.key, 10));
          return;
        }
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          ctx.setPrefixActive(false);
          ctx.say('');
          ctx.openTagPicker();
          return;
        }
        if (e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          ctx.setPrefixActive(false);
          ctx.say('');
          ctx.openWorkspaceModal();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          ctx.setPrefixActive(false);
          ctx.say('');
          return;
        }
        ctx.setPrefixActive(false);
      }

      if (!isNormalInputIdle || e.ctrlKey || e.metaKey || e.altKey) return;

      const item = curItem;
      const count = rows.length;
      const isVisual = ctx.isVisualActive ? ctx.isVisualActive() : Boolean(ctx.visualMode?.active);
      const wasD = pDRef.current;
      pDRef.current = false;
      const wasClearDone = ctx.pendingClearDoneRef.current;
      ctx.pendingClearDoneRef.current = false;

      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          ctx.navigateSelection((prev) => prev + 1, isVisual);
          break;
        case 'k':
        case 'ArrowUp':
          ctx.navigateSelection((prev) => prev - 1, isVisual);
          break;
        case 'g':
          ctx.navigateSelection(0, isVisual);
          break;
        case 'G':
          ctx.navigateSelection(count - 1, isVisual);
          break;
        case 'v':
          ctx.enterVisualMode();
          break;
        case 'V':
          ctx.selectAllVisibleVisual();
          break;
        case ':':
          ctx.openPalette();
          break;
        case 'B':
          if (item?.todo) {
            ctx.openBreakdownModal(item.todo);
          } else {
            ctx.say('Select a task to break down');
          }
          break;
        case 'P':
          ctx.toggleAlwaysOnTop();
          break;
        case 'a':
          ctx.openPrompt('add', '', 'New todo');
          break;
        case 's':
          if (item) {
            ctx.openPrompt('add-subtask', '', `New subtask for "${item.todo.title}"`);
          }
          break;
        case 'z':
        case 'Tab':
          ctx.toggleCollapse();
          break;
        case 'Z':
          ctx.toggleAllCollapse();
          break;
        case 'p':
          if (item) {
            ctx.run(null, () => ctx.attachDocument(item.todo));
          }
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
        case 'Enter':
          if (item?.kind === 'attachment') {
            ctx.openAttachmentFile(item.attachment);
            break;
          }
          // fall through to edit for todo and subtask
        case 'e':
          if (item?.kind === 'todo') {
            ctx.openPrompt('edit', item.todo.title, 'Edit todo');
          } else if (item?.kind === 'subtask') {
            ctx.openPrompt('edit-subtask', item.subtask.title, 'Edit subtask');
          }
          break;
        case 'E':
          if (item?.kind === 'todo') {
            ctx.startInlineEdit('todo', item.todo.id);
          } else if (item?.kind === 'subtask') {
            ctx.startInlineEdit('subtask', item.subtask.id);
          }
          break;
        case 'x':
        case ' ':
          if (isVisual && ctx.visualTodos?.length > 0) {
            const selectedList = ctx.visualTodos;
            ctx.exitVisualMode();
            ctx.run(null, () => ctx.batchToggleDone(selectedList));
          } else if (item?.kind === 'todo') {
            ctx.run(null, () => ctx.toggle(item.todo));
          } else if (item?.kind === 'subtask') {
            ctx.run(null, () => ctx.toggleSubtask(item.subtask));
          }
          break;
        case 'y':
          if (isVisual && ctx.visualTodos?.length > 0) {
            const md = ctx.visualTodos.map((t) => formatChecklist(t, [])).join('\n');
            window.api.writeClipboard(md).then(() =>
              ctx.say(`Copied ${ctx.visualTodos.length} ${ctx.visualTodos.length === 1 ? 'task' : 'tasks'}`)
            );
            ctx.exitVisualMode();
          } else if (item?.kind === 'subtask') {
            ctx.copySubtask(item.subtask);
          } else if (item) {
            ctx.copyTodo(item.todo);
          }
          break;
        case 'Y':
          if (isVisual && ctx.visualTodos?.length > 0) {
            const md = ctx.visualTodos.map((t) => formatChecklist(t, t.subtasks || [])).join('\n');
            window.api.writeClipboard(md).then(() =>
              ctx.say(`Copied ${ctx.visualTodos.length} tasks with subtasks`)
            );
            ctx.exitVisualMode();
          } else if (item) {
            ctx.copyTodo(item.todo, true);
          }
          break;
        case 'd':
          if (isVisual && ctx.visualTodos?.length > 0) {
            if (wasD) {
              const selectedList = ctx.visualTodos;
              ctx.exitVisualMode();
              ctx.run(null, () => ctx.batchRemove(selectedList));
            } else {
              pDRef.current = true;
              ctx.say(`Press d again to delete ${ctx.visualTodos.length} selected ${ctx.visualTodos.length === 1 ? 'task' : 'tasks'}`);
            }
          } else if (wasD && item) {
            if (item.kind === 'todo') {
              ctx.run(null, () => ctx.remove(item.todo));
            } else if (item.kind === 'subtask') {
              ctx.run(null, () => ctx.removeSubtask(item.subtask));
            } else if (item.kind === 'attachment') {
              ctx.run(null, () => ctx.removeAttachment(item.todo, item.attachment));
            }
          } else {
            pDRef.current = true;
          }
          break;
        case 'D': {
          const doneCount = ctx.matchingDoneTodos?.length || 0;
          if (doneCount === 0) {
            ctx.say('No completed tasks to clear');
            break;
          }
          if (wasClearDone) {
            ctx.run(null, () => ctx.clearCompleted(ctx.matchingDoneTodos));
          } else {
            ctx.pendingClearDoneRef.current = true;
            ctx.say(`Press D again to clear ${doneCount} completed ${doneCount === 1 ? 'task' : 'tasks'}`);
          }
          break;
        }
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
          ctx.openPrompt('filter', curFilter, 'Filter');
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
          if (isVisual && ctx.visualTodos?.length > 0) {
            const list = ctx.visualTodos;
            ctx.exitVisualMode();
            ctx.run(`Fixing grammar (0/${list.length})…`, () =>
              ctx.aiFix(list, {
                onProgress: (done, total) => ctx.say(`Fixing grammar (${done}/${total})…`),
              })
            );
          } else if (item?.kind === 'todo') {
            ctx.run('Fixing grammar…', () => ctx.aiFix([item.todo]));
          } else if (item?.kind === 'subtask') {
            ctx.run('Fixing grammar…', () => ctx.aiFixSubtask(item.subtask));
          }
          break;
        case 'F': {
          const openTodos = allTodos.filter((t) => !t.done);
          ctx.run(openTodos.length ? `Fixing grammar (0/${openTodos.length})…` : 'Fixing grammar…', () =>
            ctx.aiFix(openTodos, {
              onProgress: (done, total) => ctx.say(`Fixing grammar (${done}/${total})…`),
            })
          );
          break;
        }
        case 't':
          if (isVisual && ctx.visualTodos?.length > 0) {
            ctx.openTagModal(null, ctx.visualTodos.map((t) => t.id));
          } else if (item?.kind === 'todo') {
            ctx.openTagModal(item.todo.id);
          } else {
            ctx.openTagModal();
          }
          break;
        case 'T':
          ctx.openTagModal();
          break;
        case 'n':
        case 'm':
          if (item?.kind === 'todo') {
            ctx.openDescModal(item.todo, 'todo');
          } else if (item?.kind === 'subtask') {
            ctx.openDescModal(item.subtask, 'subtask');
          } else if (item?.kind === 'attachment') {
            ctx.openDescModal(item.todo, 'todo');
          } else {
            ctx.say('Select a task or subtask to view description');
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
          if (isVisual) {
            ctx.exitVisualMode();
            ctx.say('');
            break;
          }
          if (curFilter) {
            ctx.setFilter('');
          }
          ctx.say('');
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
        ctx.descModal?.open ||
        ctx.tagModal?.open ||
        ctx.tagPickerOpen ||
        ctx.workspaceModalOpen ||
        ctx.pasteModal?.open ||
        ctx.paletteOpen ||
        ctx.breakdownModal?.open ||
        ctx.helpOpen
      ) {
        return;
      }

      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'TEXTAREA' || (activeEl.tagName === 'INPUT' && activeEl.id !== 'prompt'))
      ) {
        return;
      }

      if (e.defaultPrevented) return;

      const text = e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
      const items = parseMultilineTodos(text);
      if (items.length > 1) {
        e.preventDefault();
        if (ctx.mode !== 'normal') {
          ctx.closePrompt();
        }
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
    <>
      <Header />
      <TagNav />
      <TodoList />
      <Footer />
      <TagModal />
      <TagPickerModal />
      <WorkspaceModal />
      <PasteConfirmModal />
      <DescriptionModal />
      <BreakdownModal />
      <PaletteModal />
      <HelpModal />
      <ConfigModal />
    </>
  );
}
