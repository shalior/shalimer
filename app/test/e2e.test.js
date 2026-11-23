const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { JSDOM } = require('jsdom');

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function startBackend(port) {
  return new Promise((resolve, reject) => {
    const bun = process.env.BUN_BINARY || 'bun';
    const mainTs = path.resolve(__dirname, '../../backend/src/main.ts');
    const proc = spawn(bun, [mainTs, 'serve', '--host=127.0.0.1', `--port=${port}`, '--no-auth'], {
      env: { ...process.env, DB_DATABASE: ':memory:' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    const onData = (data) => {
      output += data.toString();
      if (output.includes(`listening on http://127.0.0.1:${port}`)) {
        proc.stdout.off('data', onData);
        resolve({
          baseUrl: `http://127.0.0.1:${port}`,
          proc,
          stop: () => proc.kill('SIGTERM'),
        });
      }
    };

    proc.stdout.on('data', onData);
    proc.stderr.on('data', (d) => { output += d.toString(); });
    proc.on('error', reject);
    proc.on('exit', (code) => {
      if (code !== 0 && !output.includes('listening on')) {
        reject(new Error(`Backend exited with code ${code}: ${output}`));
      }
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, timeout = 3000, step = 25) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const res = await fn();
      if (res) return res;
    } catch (err) {
      lastErr = err;
    }
    await sleep(step);
  }
  if (lastErr) throw lastErr;
  const finalRes = await fn();
  if (!finalRes) throw new Error('Timed out waiting for condition');
  return finalRes;
}

function pressKey(window, key, options = {}) {
  const event = new window.KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  window.document.dispatchEvent(event);
}

function dispatchPaste(window, target, text) {
  const event = new window.Event('paste', { bubbles: true, cancelable: true });
  event.clipboardData = {
    getData: (format) => {
      if (format === 'text/plain' || format === 'text') return text;
      return '';
    },
  };
  target.dispatchEvent(event);
}

function setInputValue(window, input, value) {
  const proto =
    input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

async function getPromptInput(window) {
  return waitFor(() => {
    const el = window.document.getElementById('prompt');
    return el && !el.hidden ? el : null;
  });
}

async function typePrompt(window, text) {
  const input = await getPromptInput(window);
  setInputValue(window, input, text);
}

async function submitPrompt(window, text) {
  const input = await getPromptInput(window);
  if (text !== undefined) {
    setInputValue(window, input, text);
  }
  await sleep(15);
  const event = new window.KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
  });
  input.dispatchEvent(event);
}

async function cancelPrompt(window) {
  const input = await getPromptInput(window);
  const event = new window.KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  input.dispatchEvent(event);
}

describe('Electron Todo App E2E Tests', () => {
  let backend;
  let bundleCode;

  before(async () => {
    const port = await findFreePort();
    backend = await startBackend(port);
    const bundlePath = path.resolve(__dirname, '../src/renderer.js');
    bundleCode = fs.readFileSync(bundlePath, 'utf8');
  });

  const createdApps = [];

  function backendFetch(method, endpoint, body) {
    return fetch(`${backend.baseUrl}/api${endpoint}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  after(() => {
    for (const app of createdApps) {
      try {
        app.dom.window.close();
      } catch {}
    }
    if (backend) backend.stop();
  });

  // latency delays every API request, like a remote backend would.
  async function createTestApp({
    initialConfigExists = true,
    hideDone = false,
    latency = 0,
    proxy = '',
    theme = 'tokyo-night',
    density = 'comfortable',
    initialUiState = {},
    initialConfig = null,
    prioritize = null,
    breakdown = null,
    autoTag = null,
    getOmarchyTheme = null,
  } = {}) {
    const attachmentsByWs = { default: {} };
    const uiStateStore = { ...initialUiState };
    const wsUiStore = {};
    const WS_UI_KEYS = new Set(['selectedTagId', 'collapsedTodoIds', 'doneSectionCollapsed', 'hideDone']);
    let currentConfigState = initialConfig
      ? structuredClone(initialConfig)
      : {
          baseUrl: backend.baseUrl,
          token: '',
          autoSpawn: false,
          proxy,
          hideDone,
          theme,
          density,
          ai: { url: '', key: '', model: '' },
        };
    const activeWsId = () => currentConfigState.activeWorkspaceId || 'default';
    const activeBaseUrl = () => {
      if (Array.isArray(currentConfigState.workspaces) && currentConfigState.workspaces.length > 0) {
        const ws = currentConfigState.workspaces.find((w) => w.id === currentConfigState.activeWorkspaceId) || currentConfigState.workspaces[0];
        return ws.baseUrl || backend.baseUrl;
      }
      return currentConfigState.baseUrl || backend.baseUrl;
    };
    const dataChangedListeners = new Set();
    const connectionListeners = new Set();
    const themeListeners = new Set();
    let alwaysOnTopState = Boolean(uiStateStore.alwaysOnTop);
    const copies = [];
    const savedConfigs = [];
    const connectionTests = [];
    const html = `<!doctype html><html><body><div id="root"></div></body></html>`;
    const dom = new JSDOM(html, {
      url: 'http://localhost/',
      runScripts: 'dangerously',
      pretendToBeVisual: true,
    });
    const { window } = dom;

    window.Element.prototype.scrollIntoView = () => {};
    if (!window.PointerEvent) {
      window.PointerEvent = class PointerEvent extends window.MouseEvent {
        constructor(type, params = {}) {
          super(type, params);
          this.pointerId = params.pointerId ?? 1;
          this.pointerType = params.pointerType ?? 'mouse';
          this.isPrimary = params.isPrimary ?? true;
        }
      };
    }

    // Mock bridge window.api
    window.api = {
      request: async (method, endpoint, body) => {
        try {
          if (latency) await sleep(latency);
          const res = await fetch(`${activeBaseUrl()}/api${endpoint}`, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
          });
          const data = await res.json().catch(() => null);
          if (!res.ok) return { error: data?.message || `Request failed (${res.status})`, status: res.status };
          return { data, status: res.status };
        } catch (err) {
          return { error: err.message, status: 500 };
        }
      },
      getConfig: async () => ({
        path: '/mock/config.json',
        exists: initialConfigExists,
        config: structuredClone(currentConfigState),
      }),
      saveConfig: async (newConfig) => {
        savedConfigs.push(newConfig);
        currentConfigState = structuredClone(newConfig);
        return { ok: true, config: structuredClone(currentConfigState) };
      },
      switchWorkspace: async (workspaceId) => {
        const target = (currentConfigState.workspaces || []).find((w) => w.id === workspaceId);
        if (!target) return { ok: false, error: `Workspace "${workspaceId}" not found.` };
        currentConfigState = {
          ...currentConfigState,
          activeWorkspaceId: target.id,
          baseUrl: target.baseUrl,
          token: target.token,
          autoSpawn: target.autoSpawn,
          proxy: target.proxy,
        };
        return { ok: true, config: structuredClone(currentConfigState), workspace: structuredClone(target) };
      },
      testConnection: async (params) => {
        connectionTests.push(params);
        const { baseUrl } = params;
        try {
          const res = await fetch(`${baseUrl}/up`);
          return res.ok ? { ok: true } : { ok: false, error: 'Failed' };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
      info: async () => ({
        mcpCommand: 'bun src/main.ts mcp',
        version: '1.2.3',
        connectionStatus: { connected: true, reconnecting: false, error: '' },
      }),
      prioritize: async (todos) => {
        if (prioritize) return prioritize(todos);
        return { data: { order: todos.map((t) => t.id), reason: '' } };
      },
      fixGrammar: async (todo) => ({ data: { title: todo.title, notes: todo.notes } }),
      breakdown: async (payload) => {
        if (breakdown) return breakdown(payload);
        return { data: { steps: [`Step 1 for ${payload.title}`, `Step 2 for ${payload.title}`] } };
      },
      autoTag: async (payload) => {
        if (autoTag) return autoTag(payload);
        return { data: { assignments: [] } };
      },
      getOmarchyTheme: async () => (getOmarchyTheme ? getOmarchyTheme() : null),
      setAlwaysOnTop: async (val) => {
        alwaysOnTopState = Boolean(val);
        uiStateStore.alwaysOnTop = alwaysOnTopState;
        return alwaysOnTopState;
      },
      onThemeChanged: (callback) => {
        themeListeners.add(callback);
        return () => themeListeners.delete(callback);
      },
      getUiState: async () => {
        const wsId = activeWsId();
        const wsBucket = wsUiStore[wsId] || (wsId === 'default' ? {} : { selectedTagId: 'all', collapsedTodoIds: [], doneSectionCollapsed: false });
        return structuredClone({ ...uiStateStore, ...wsBucket });
      },
      saveUiState: async (next) => {
        const wsId = activeWsId();
        if (!wsUiStore[wsId]) wsUiStore[wsId] = {};
        for (const [k, v] of Object.entries(next || {})) {
          if (WS_UI_KEYS.has(k)) {
            wsUiStore[wsId][k] = v;
            if (wsId === 'default') uiStateStore[k] = v;
          } else {
            uiStateStore[k] = v;
          }
        }
      },
      getAttachments: async () => structuredClone(attachmentsByWs[activeWsId()] || {}),
      addAttachments: async (todoId, filePaths) => {
        const wsId = activeWsId();
        if (!attachmentsByWs[wsId]) attachmentsByWs[wsId] = {};
        if (!attachmentsByWs[wsId][String(todoId)]) attachmentsByWs[wsId][String(todoId)] = [];
        for (const p of filePaths) {
          attachmentsByWs[wsId][String(todoId)].push({
            id: 'att-' + Math.random().toString(36).slice(2, 6),
            name: path.basename(p),
            path: p,
          });
        }
        return structuredClone(attachmentsByWs[wsId]);
      },
      removeAttachment: async (todoId, attId) => {
        const wsId = activeWsId();
        const store = attachmentsByWs[wsId] || {};
        if (store[String(todoId)]) {
          store[String(todoId)] = store[String(todoId)].filter(
            (a) => a.id !== attId
          );
        }
        return structuredClone(store);
      },
      saveAllAttachments: async (data) => {
        attachmentsByWs[activeWsId()] = structuredClone(data || {});
      },
      openAttachment: async (filePath) => ({ ok: true }),
      pickAttachments: async () => ['/tmp/document.pdf'],
      writeClipboard: async (text) => {
        copies.push(text);
        return true;
      },
      onDataChanged: (callback) => {
        dataChangedListeners.add(callback);
        return () => dataChangedListeners.delete(callback);
      },
      onConnectionStatus: (callback) => {
        connectionListeners.add(callback);
        return () => connectionListeners.delete(callback);
      },
    };

    window.eval(bundleCode);

    // Wait for initial render and listeners to mount
    await waitFor(() => window.document.getElementById('count') || window.document.getElementById('config-modal'));
    await sleep(40);

    const appInstance = {
      window,
      dom,
      triggerDataChanged: () => {
        for (const cb of dataChangedListeners) cb();
      },
      triggerConnectionStatus: (st) => {
        for (const cb of connectionListeners) cb(st);
      },
      triggerThemeChanged: (palette) => {
        for (const cb of themeListeners) cb(palette);
      },
      getAlwaysOnTop: () => alwaysOnTopState,
      uiStateStore,
      copies,
      savedConfigs,
      connectionTests,
    };
    createdApps.push(appInstance);
    return appInstance;
  }

  it('Flow 1: displays empty state and count on clean launch', async () => {
    const { window } = await createTestApp();

    await waitFor(() => {
      const empty = window.document.getElementById('empty');
      return empty && !empty.hidden;
    });

    const count = window.document.getElementById('count');
    assert.strictEqual(count.textContent, '0 open');
  });

  it('Flow 2: creates a todo via keyboard shortcut "a" and displays in list', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.getElementById('count')?.textContent === '0 open');

    // Press 'a' to open prompt
    pressKey(window, 'a');

    const prompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.strictEqual(prompt.placeholder, 'New todo');

    // Type and press Enter
    await submitPrompt(window, 'Ship React Migration');

    // Wait for the new todo item to appear in the list
    await waitFor(() => {
      const items = window.document.querySelectorAll('#list li.item-todo');
      return items.length === 1 && items[0].textContent.includes('Ship React Migration');
    });

    const count = window.document.getElementById('count');
    assert.strictEqual(count.textContent, '1 open');

    const empty = window.document.getElementById('empty');
    assert.strictEqual(empty.hidden, true);
  });

  it('Flow 3: adds subtask to selected todo with shortcut "s"', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Press 's' to add a subtask for currently selected item
    pressKey(window, 's');

    const prompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.match(prompt.placeholder, /New subtask for/);

    await submitPrompt(window, 'Write end-to-end tests');

    // Wait for subtask item to render
    await waitFor(() => {
      const subtask = window.document.querySelector('#list li.item-subtask');
      return subtask && subtask.textContent.includes('Write end-to-end tests');
    });

    const subtask = window.document.querySelector('#list li.item-subtask');
    assert.ok(subtask.textContent.includes('└─'));
    assert.ok(subtask.textContent.includes('[ ]'));

    // Parent todo badge shows 0 of 1 subtasks done
    const badge = window.document.querySelector('#list li.item-todo .badge');
    assert.strictEqual(badge.textContent, '[0/1]');
  });

  it('Flow 4: toggles subtask completion with "x" and updates parent badge', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelector('#list li.item-subtask'));

    // Move selection down to subtask
    pressKey(window, 'j');

    await waitFor(() => {
      const sub = window.document.querySelector('#list li.item-subtask');
      return sub && sub.classList.contains('selected');
    });

    // Press 'x' to toggle subtask
    pressKey(window, 'x');

    await waitFor(() => {
      const sub = window.document.querySelector('#list li.item-subtask');
      return sub && sub.classList.contains('done');
    });

    const badge = window.document.querySelector('#list li.item-todo .badge');
    assert.strictEqual(badge.textContent, '[1/1]');
  });

  it('Flow 5: navigates between items with "j" and "k", and toggles todo with "x"', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Add a second todo
    pressKey(window, 'a');
    await submitPrompt(window, 'Review PR');

    await waitFor(() => {
      const todos = window.document.querySelectorAll('#list li.item-todo');
      return todos.length === 2;
    });

    // Move to bottom with 'G'
    pressKey(window, 'G');
    await waitFor(() => {
      const rows = window.document.querySelectorAll('#list li');
      return rows[rows.length - 1].classList.contains('selected');
    });

    // Move to top with 'g'
    pressKey(window, 'g');
    await waitFor(() => {
      const rows = window.document.querySelectorAll('#list li');
      return rows[0].classList.contains('selected');
    });

    // Toggle top todo with 'x'
    pressKey(window, 'x');

    await waitFor(() => {
      const doneTodo = window.document.querySelector('#list li.item-todo.done');
      return doneTodo !== null;
    });

    // Hide completed items with 'h'
    pressKey(window, 'h');

    await waitFor(() => {
      const count = window.document.getElementById('count');
      return count.textContent.includes('done hidden');
    });

    // Toggle 'h' back
    pressKey(window, 'h');
    await waitFor(() => {
      const count = window.document.getElementById('count');
      return !count.textContent.includes('done hidden');
    });
  });

  it('Flow 6: deletes item with "dd" and restores with "u"', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    const getTodoCount = () => window.document.querySelectorAll('#list li.item-todo').length;
    const initialTodos = getTodoCount();

    // Move to first item
    pressKey(window, 'g');

    // Press 'd' once (pending delete)
    pressKey(window, 'd');
    // Press 'd' second time
    pressKey(window, 'd');

    await waitFor(() => {
      return getTodoCount() === initialTodos - 1;
    });

    const status = window.document.getElementById('status');
    assert.ok(status.textContent.includes('Deleted. u to undo.'));

    // Press 'u' to undo
    pressKey(window, 'u');

    await waitFor(() => {
      return getTodoCount() === initialTodos;
    });
  });

  it('Flow 7: live filtering with "/" and clearing with "Escape"', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Open filter prompt
    pressKey(window, '/');

    const prompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.strictEqual(prompt.placeholder, 'Filter');

    // Filter by "Review"
    await typePrompt(window, 'Review');

    await waitFor(() => {
      const items = window.document.querySelectorAll('#list li.item-todo');
      return items.length === 1 && items[0].textContent.includes('Review');
    });

    const count = window.document.getElementById('count');
    assert.ok(count.textContent.includes('/Review'));

    // Press Escape to clear filter
    await cancelPrompt(window);

    await waitFor(() => {
      const items = window.document.querySelectorAll('#list li.item-todo');
      return items.length > 1;
    });
  });

  it('Flow 8: opens help modal with "?" and closes with "Escape"', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.getElementById('count'));

    // Press '?'
    pressKey(window, '?');

    const help = await waitFor(() => window.document.getElementById('help'));
    assert.ok(help.textContent.includes('Keys'));
    assert.ok(help.textContent.includes('MCP server (stdio): bun src/main.ts mcp'));

    // Press Escape to close help
    pressKey(window, 'Escape');

    await waitFor(() => window.document.getElementById('help') === null);
  });

  it('Flow 9: displays first-run setup modal when configuration does not exist', async () => {
    const { window } = await createTestApp({ initialConfigExists: false });

    await waitFor(() => {
      const modal = window.document.getElementById('config-modal');
      return modal !== null;
    });

    const title = window.document.getElementById('config-title');
    assert.strictEqual(title.textContent, 'Welcome to Shalimer');

    // Cancel button should be hidden during first-run setup
    const cancelBtn = window.document.getElementById('btn-cancel-config');
    assert.strictEqual(cancelBtn, null);
  });

  it('Flow 10: edits a todo with shortcut "e" and updates title', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Select first todo
    pressKey(window, 'g');

    // Press 'e' to edit
    pressKey(window, 'e');

    const prompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.strictEqual(prompt.placeholder, 'Edit todo');

    await submitPrompt(window, 'Ship React Migration - Completed');

    await waitFor(() => {
      const item = window.document.querySelector('#list li.item-todo');
      return item && item.textContent.includes('Ship React Migration - Completed');
    });
  });

  it('Flow 11: manages tags with "T" modal, tags todo with "t", and switches tags with Alt+1..9 and Ctrl+b', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Press 'T' to open tag modal
    pressKey(window, 'T');

    await waitFor(() => {
      const modal = window.document.getElementById('tag-modal');
      return modal !== null;
    });

    // Create a new tag 'backend-work'
    const tagInput = window.document.querySelector('#tag-modal input[placeholder*="tag-name"]');
    assert.ok(tagInput);
    setInputValue(window, tagInput, 'backend-work');

    const addTagBtn = window.document.querySelector('#tag-modal form button[type="submit"]');
    assert.ok(addTagBtn);
    addTagBtn.click();

    // Verify tag appears in list
    await waitFor(() => {
      return window.document.body.textContent.includes('#backend-work');
    });

    // Close tag modal with Escape
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-modal') === null);

    // Select first todo and press 't' to tag it
    pressKey(window, 'g');
    pressKey(window, 't');

    await waitFor(() => window.document.getElementById('tag-modal') !== null);

    // Find and toggle tag button in the active task section
    const toggleBtn = await waitFor(() => {
      const buttons = Array.from(window.document.querySelectorAll('#tag-modal button'));
      return buttons.find((b) => b.textContent.includes('#backend-work'));
    });
    toggleBtn.click();

    await waitFor(() => toggleBtn.textContent.includes('✓'));

    // Close tag modal
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-modal') === null);

    // Verify tag pill is visible on todo item
    await waitFor(() => {
      const pill = window.document.querySelector('#list li.item-todo .tags');
      return pill && pill.textContent.includes('#backend-work');
    });

    // Track scrollIntoView calls in TagNav to verify auto-scrolling to active tag
    let lastScrolledTag = null;
    let lastScrollOpts = null;
    const origScrollIntoView = window.Element.prototype.scrollIntoView;
    window.Element.prototype.scrollIntoView = function(opts) {
      if (this.closest?.('.tag-nav-container')) {
        lastScrolledTag = this;
        lastScrollOpts = opts;
      }
      return origScrollIntoView?.call(this, opts);
    };

    // Switch to tag using Alt+2 (Tab 1 is All, Tab 2 is #backend-work)
    pressKey(window, '2', { altKey: true });

    await waitFor(() => {
      const status = window.document.getElementById('status');
      return status && status.textContent.includes('Filter: #backend-work');
    });

    // Verify TagNav scrolled to active tag
    await waitFor(() => lastScrolledTag && lastScrolledTag.textContent.includes('#backend-work'));
    assert.strictEqual(lastScrollOpts?.inline, 'nearest');
    assert.strictEqual(lastScrolledTag.getAttribute('data-active'), 'true');

    // Verify tag pill is NOT shown in tag list itself
    await waitFor(() => {
      return window.document.querySelector('#list li.item-todo .tags') === null;
    });

    // Switch back to All using prefix Ctrl+b then 1
    pressKey(window, 'b', { ctrlKey: true });
    await waitFor(() => {
      const status = window.document.getElementById('status');
      return status && status.textContent.includes('PREFIX');
    });

    pressKey(window, '1');
    await waitFor(() => {
      const status = window.document.getElementById('status');
      return status && status.textContent.includes('Filter: All tasks');
    });

    // Verify TagNav scrolled back to All tab
    await waitFor(() => lastScrolledTag && lastScrolledTag.textContent.includes('All'));
    assert.strictEqual(lastScrollOpts?.inline, 'nearest');
    assert.strictEqual(lastScrolledTag.getAttribute('data-active'), 'true');

    // Verify tag pill is visible again in All section
    await waitFor(() => {
      const pill = window.document.querySelector('#list li.item-todo .tags');
      return pill && pill.textContent.includes('#backend-work');
    });
  });

  it('Flow 12: sets and views markdown descriptions on tasks and subtasks, shows excerpt in list, and toggles view/edit modes', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Select the first todo with 'g'
    pressKey(window, 'g');

    // Press 'n' to open description modal for the selected task
    pressKey(window, 'n');

    await waitFor(() => {
      const modal = window.document.getElementById('description-modal');
      return modal !== null;
    });

    // Verify TASK badge is visible
    assert.ok(window.document.body.textContent.includes('TASK'));

    // Switch to edit mode if currently in view mode
    const editBtn = Array.from(window.document.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit') || b.textContent.includes('Write Description')
    );
    if (editBtn) editBtn.click();

    // Verify textarea is available
    const textarea = await waitFor(() => window.document.querySelector('textarea'));
    assert.ok(textarea);

    // Enter Markdown content for the task
    const taskMarkdown = `# Task Details

- Step 1: Implementation
- Step 2: Verification

> Important note about task execution.`;

    setInputValue(window, textarea, taskMarkdown);

    // Click Save Changes button
    const saveBtn = Array.from(window.document.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Save Changes')
    );
    assert.ok(saveBtn);
    saveBtn.click();

    // Verify View mode renders markdown (h1 element and list items)
    await waitFor(() => {
      const h1 = window.document.querySelector('.markdown-body h1');
      return h1 && h1.textContent.includes('Task Details');
    });

    const listItems = window.document.querySelectorAll('.markdown-body li');
    assert.ok(listItems.length >= 2);

    // Close description modal with Escape
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('description-modal') === null);

    // Verify excerpt is rendered on the todo item in the list
    await waitFor(() => {
      const todoNotes = window.document.querySelector('#list li.item-todo .notes');
      return todoNotes && todoNotes.textContent.includes('Task Details');
    });

    // Add a new subtask to this todo with 's' to deterministically test subtask description
    pressKey(window, 's');
    const prompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.match(prompt.placeholder, /New subtask for/);
    await submitPrompt(window, 'Flow 12 Subtask');

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      const sub = subs.find((s) => s.textContent.includes('Flow 12 Subtask'));
      return sub && sub.classList.contains('selected');
    });

    // Press 'm' to open description modal for the subtask
    pressKey(window, 'm');

    await waitFor(() => {
      const modal = window.document.getElementById('description-modal');
      return modal !== null;
    });

    // Verify SUBTASK badge is visible
    assert.ok(window.document.body.textContent.includes('SUBTASK'));

    // Switch to edit mode
    const subEditBtn = Array.from(window.document.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit') || b.textContent.includes('Write Description')
    );
    if (subEditBtn) subEditBtn.click();

    const subTextarea = await waitFor(() => window.document.querySelector('textarea'));
    assert.ok(subTextarea);

    const subMarkdown = `### Subtask Details\n\nVerify all tests pass before committing.`;
    setInputValue(window, subTextarea, subMarkdown);

    // Save using Ctrl+Enter
    pressKey(window, 'Enter', { ctrlKey: true });

    // Verify rendered markdown in view mode
    await waitFor(() => {
      const h3 = window.document.querySelector('.markdown-body h3');
      return h3 && h3.textContent.includes('Subtask Details');
    });

    // Close modal
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('description-modal') === null);

    // Verify subtask excerpt is rendered in list
    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      const sub = subs.find((s) => s.textContent.includes('Flow 12 Subtask'));
      const notes = sub?.querySelector('.notes');
      return notes && notes.textContent.includes('Subtask Details');
    });

    // Re-open description modal by pressing 'm'
    pressKey(window, 'm');
    await waitFor(() => window.document.getElementById('description-modal') !== null);

    // Press 'e' in view mode to switch to edit mode
    pressKey(window, 'e');
    await waitFor(() => window.document.querySelector('textarea') !== null);

    // Close modal with Escape
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('description-modal') === null);
  });

  it('Flow 13: collapses and expands subtasks with keyboard shortcuts "z" and "Z" and mouse toggle', async () => {
    const { window } = await createTestApp();

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Create a new todo dedicated to collapse testing
    pressKey(window, 'a');
    await submitPrompt(window, 'Collapsible Feature Task');

    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.some((it) => it.textContent.includes('Collapsible Feature Task'));
    });

    // When a todo is created, it is automatically selected
    await waitFor(() => {
      const selectedItem = window.document.querySelector('#list li.selected');
      return selectedItem && selectedItem.textContent.includes('Collapsible Feature Task');
    });

    // Add subtask
    pressKey(window, 's');
    await submitPrompt(window, 'Step 1: Planning');

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      return subs.some((s) => s.textContent.includes('Step 1: Planning'));
    });

    // Verify subtask is visible and fold indicator shows ▾
    let featureTodo = await waitFor(() => {
      const el = Array.from(window.document.querySelectorAll('#list li.item-todo')).find((it) =>
        it.textContent.includes('Collapsible Feature Task')
      );
      return el?.querySelector('.fold-indicator') ? el : null;
    });
    assert.strictEqual(featureTodo.querySelector('.fold-indicator')?.textContent, '▾');

    // Press 'z' on parent todo to collapse subtasks
    pressKey(window, 'z');

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      return !subs.some((s) => s.textContent.includes('Step 1: Planning'));
    });

    // Verify UI reflects collapsed state: fold indicator is ▸ and contains "collapsed"
    featureTodo = Array.from(window.document.querySelectorAll('#list li.item-todo')).find((it) =>
      it.textContent.includes('Collapsible Feature Task')
    );
    assert.strictEqual(featureTodo.querySelector('.fold-indicator')?.textContent, '▸');
    assert.ok(featureTodo.querySelector('.subtasks-toggle')?.textContent.includes('collapsed'));

    // Press 'z' again to expand subtasks
    pressKey(window, 'z');

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      return subs.some((s) => s.textContent.includes('Step 1: Planning'));
    });

    featureTodo = Array.from(window.document.querySelectorAll('#list li.item-todo')).find((it) =>
      it.textContent.includes('Collapsible Feature Task')
    );
    assert.strictEqual(featureTodo.querySelector('.fold-indicator')?.textContent, '▾');

    // Move selection down to the subtask with 'j'
    pressKey(window, 'j');
    await waitFor(() => {
      const selectedItem = window.document.querySelector('#list li.selected');
      return selectedItem && selectedItem.classList.contains('item-subtask');
    });

    // Press 'z' while on subtask: should collapse and move selection to parent todo
    pressKey(window, 'z');

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      const notInList = !subs.some((s) => s.textContent.includes('Step 1: Planning'));
      const selectedItem = window.document.querySelector('#list li.selected');
      const parentSelected = selectedItem && selectedItem.textContent.includes('Collapsible Feature Task');
      return notInList && parentSelected;
    });

    // Test 'Z' shortcut: toggle all collapse
    // First 'Z' ensures all todos with subtasks are collapsed
    pressKey(window, 'Z');

    await waitFor(() => {
      const subs = window.document.querySelectorAll('#list li.item-subtask');
      return subs.length === 0;
    });

    // Pressing 'Z' when all are collapsed expands all
    pressKey(window, 'Z');

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      return subs.some((s) => s.textContent.includes('Step 1: Planning'));
    });

    // Pressing 'Z' again collapses all
    pressKey(window, 'Z');

    await waitFor(() => {
      const subs = window.document.querySelectorAll('#list li.item-subtask');
      return subs.length === 0;
    });

    // Test mouse click on subtasks-toggle pill to expand
    featureTodo = Array.from(window.document.querySelectorAll('#list li.item-todo')).find((it) =>
      it.textContent.includes('Collapsible Feature Task')
    );
    const toggleBtn = featureTodo.querySelector('.subtasks-toggle');
    assert.ok(toggleBtn, 'Toggle button exists');
    toggleBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      return subs.some((s) => s.textContent.includes('Step 1: Planning'));
    });
  });

  it('Flow 14: refreshes data manually via "R" shortcut and header button, and automatically on DB change events', async () => {
    const { window, triggerDataChanged } = await createTestApp();
    // Simulates another client (e.g. an MCP tool) writing to the backend
    const createExternally = async (title) => {
      const { status } = await window.api.request('POST', '/todos', { title });
      assert.strictEqual(status, 201);
    };

    await waitFor(() => {
      const count = window.document.getElementById('count');
      return count && count.textContent.includes('open');
    });

    // Simulate an external MCP tool creating a todo directly on the backend
    await createExternally('Task created via MCP');

    // Verify the refresh button exists in Header
    const refreshBtn = window.document.getElementById('btn-refresh');
    assert.ok(refreshBtn, 'Header refresh button should exist');
    assert.strictEqual(refreshBtn.title, 'Refresh data (R)');

    // Press keyboard shortcut "R" to trigger manual refresh
    pressKey(window, 'R');

    // Task should now appear in the list
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.some((it) => it.textContent.includes('Task created via MCP'));
    });

    const statusEl = window.document.getElementById('status');
    assert.strictEqual(statusEl?.textContent?.trim(), '●Refreshed.');

    // Simulate another external task added by MCP
    await createExternally('Second MCP Todo');

    // Test clicking the refresh button
    refreshBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.some((it) => it.textContent.includes('Second MCP Todo'));
    });

    // Simulate a third task and verify automatic update via a live data-changed event
    await createExternally('Third Todo via Live Event');

    // Trigger the real-time DB change event that main.js sends to the renderer
    triggerDataChanged();

    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.some((it) => it.textContent.includes('Third Todo via Live Event'));
    });

    // While a prompt is open, a live change waits until the prompt closes
    pressKey(window, 'a');
    await getPromptInput(window);
    await createExternally('Deferred Live Todo');
    triggerDataChanged();
    await sleep(100);
    const listText = () => window.document.getElementById('list').textContent;
    assert.ok(!listText().includes('Deferred Live Todo'));

    await cancelPrompt(window);
    await waitFor(() => listText().includes('Deferred Live Todo'));
  });

  it('Flow 15: copies the selected item with "y" and the todo with subtasks with "Y"', async () => {
    const { window, copies } = await createTestApp();
    const selectedHas = (text) =>
      waitFor(() => window.document.querySelector('#list li.selected')?.textContent.includes(text));
    const statusIs = (text) =>
      waitFor(() => window.document.getElementById('status')?.textContent.endsWith(text));
    const copyWith = async (key) => {
      const n = copies.length;
      pressKey(window, key);
      await waitFor(() => copies.length > n);
      return copies[n];
    };

    // A todo with one done and one open subtask; each new row is auto-selected
    pressKey(window, 'a');
    await submitPrompt(window, 'Copy Feature Task');
    await selectedHas('Copy Feature Task');
    pressKey(window, 's');
    await submitPrompt(window, 'Subtask One');
    await selectedHas('Subtask One');
    pressKey(window, 'x');
    await waitFor(() => window.document.querySelector('#list li.item-subtask.selected.done'));
    pressKey(window, 's');
    await submitPrompt(window, 'Subtask Two');
    await selectedHas('Subtask Two');
    pressKey(window, 'k');
    pressKey(window, 'k');
    await selectedHas('Copy Feature Task');

    const full = '- [ ] Copy Feature Task\n  - [x] Subtask One\n  - [ ] Subtask Two';
    assert.strictEqual(await copyWith('Y'), full);
    await statusIs('Copied todo with 2 subtasks');

    assert.strictEqual(await copyWith('y'), '- [ ] Copy Feature Task');
    await statusIs('Copied todo');

    pressKey(window, 'j');
    await selectedHas('Subtask One');
    assert.strictEqual(await copyWith('y'), '- [x] Subtask One');
    await statusIs('Copied subtask');

    // From a subtask, 'Y' still copies the parent todo with all its subtasks
    assert.strictEqual(await copyWith('Y'), full);
  });

  it('Flow 16: creates tasks below and above current task via keyboard shortcuts "o" and "O"', async () => {
    const { window } = await createTestApp();
    const selectedHas = (text) =>
      waitFor(() => window.document.querySelector('#list li.selected')?.textContent.includes(text));

    // Create an initial task with "a"
    pressKey(window, 'a');
    await submitPrompt(window, 'Task Middle');
    await selectedHas('Task Middle');

    // Press 'o' to create task below current task
    pressKey(window, 'o');
    const promptBelow = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.strictEqual(promptBelow.placeholder, 'New todo below');
    await submitPrompt(window, 'Task Below');

    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      const idxMiddle = items.findIndex((it) => it.textContent.includes('Task Middle'));
      const idxBelow = items.findIndex((it) => it.textContent.includes('Task Below'));
      return idxMiddle !== -1 && idxBelow === idxMiddle + 1;
    });
    await selectedHas('Task Below');

    // Move back to 'Task Middle' and press 'O' to create task above current task
    pressKey(window, 'k');
    await selectedHas('Task Middle');

    pressKey(window, 'O');
    const promptAbove = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.strictEqual(promptAbove.placeholder, 'New todo above');
    await submitPrompt(window, 'Task Above');

    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      const idxAbove = items.findIndex((it) => it.textContent.includes('Task Above'));
      const idxMiddle = items.findIndex((it) => it.textContent.includes('Task Middle'));
      const idxBelow = items.findIndex((it) => it.textContent.includes('Task Below'));
      return (
        idxAbove !== -1 &&
        idxMiddle === idxAbove + 1 &&
        idxBelow === idxMiddle + 1
      );
    });
    await selectedHas('Task Above');

    // Undo should remove 'Task Above' and restore order
    pressKey(window, 'u');
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      const idxAbove = items.findIndex((it) => it.textContent.includes('Task Above'));
      const idxMiddle = items.findIndex((it) => it.textContent.includes('Task Middle'));
      const idxBelow = items.findIndex((it) => it.textContent.includes('Task Below'));
      return idxAbove === -1 && idxMiddle !== -1 && idxBelow === idxMiddle + 1;
    });

    // After undoing Task Above, Task Middle is selected
    await selectedHas('Task Middle');
    pressKey(window, 's');
    await submitPrompt(window, 'Middle Subtask');
    await selectedHas('Middle Subtask');

    // While focused on subtask, press 'o' to create task below the parent task
    pressKey(window, 'o');
    const promptFromSub = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });
    assert.strictEqual(promptFromSub.placeholder, 'New todo below');
    await submitPrompt(window, 'Task After Middle Group');

    await waitFor(() => {
      const allRows = Array.from(window.document.querySelectorAll('#list li'));
      const idxMiddle = allRows.findIndex((it) => it.textContent.includes('Task Middle'));
      const idxSub = allRows.findIndex((it) => it.textContent.includes('Middle Subtask'));
      const idxNew = allRows.findIndex((it) => it.textContent.includes('Task After Middle Group'));
      const idxBelow = allRows.findIndex((it) => it.textContent.includes('Task Below'));
      return (
        idxMiddle !== -1 &&
        idxSub === idxMiddle + 1 &&
        idxNew === idxSub + 1 &&
        idxBelow === idxNew + 1
      );
    });
    await selectedHas('Task After Middle Group');
  });

  it('Flow 17: opens tag picker modal via prefix+s, searches tags, selects tag with Enter to open tag list and close modal', async () => {
    const { window } = await createTestApp();

    // Create two tags via 'T' modal
    pressKey(window, 'T');
    await waitFor(() => window.document.getElementById('tag-modal') !== null);

    const tagInput = await waitFor(() =>
      window.document.querySelector('#tag-modal input[placeholder*="tag-name"]')
    );
    assert.ok(tagInput);

    const addBtn = window.document.querySelector('#tag-modal form button[type="submit"]');
    assert.ok(addBtn);

    setInputValue(window, tagInput, 'urgent');
    addBtn.click();
    await waitFor(() => window.document.body.textContent.includes('#urgent'));

    setInputValue(window, tagInput, 'archived');
    addBtn.click();
    await waitFor(() => window.document.body.textContent.includes('#archived'));

    // Close tag modal
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-modal') === null);

    // Enter prefix mode with Ctrl+b
    pressKey(window, 'b', { ctrlKey: true });
    await waitFor(() => {
      const status = window.document.getElementById('status');
      return status && status.textContent.includes('PREFIX');
    });

    // Press 's' to open tag picker modal
    pressKey(window, 's');
    await waitFor(() => window.document.getElementById('tag-picker-modal') !== null);

    // Verify search input is present
    const searchInput = await waitFor(() => window.document.getElementById('tag-picker-search'));
    assert.ok(searchInput);

    // Search for 'urg'
    setInputValue(window, searchInput, 'urg');

    await waitFor(() => {
      const items = window.document.querySelectorAll('#tag-picker-list [role="option"]');
      return items.length === 1 && items[0].textContent.includes('#urgent');
    });

    // Press Enter to select the searched tag
    pressKey(window, 'Enter');

    // Verify modal is closed
    await waitFor(() => window.document.getElementById('tag-picker-modal') === null);

    // Verify tag list is opened / filter is active for #urgent
    await waitFor(() => {
      const status = window.document.getElementById('status');
      return status && status.textContent.includes('Filter: #urgent');
    });

    // Test cancel with Escape: open picker again
    pressKey(window, 'b', { ctrlKey: true });
    await waitFor(() => {
      const status = window.document.getElementById('status');
      return status && status.textContent.includes('PREFIX');
    });
    pressKey(window, 's');
    await waitFor(() => window.document.getElementById('tag-picker-modal') !== null);

    // Press Escape to cancel
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-picker-modal') === null);

    // Verify #urgent tab remains selected in TagNav
    const urgentTab = await waitFor(() => {
      const tabs = Array.from(window.document.querySelectorAll('.tag-nav-container button'));
      return tabs.find((b) => b.textContent.includes('#urgent') && b.className.includes('bg-selected'));
    });
    assert.ok(urgentTab);
  });

  it('Flow 18: creates multiple items from multiline paste after confirmation, supports cancellation, subtasks, and batch undo', async () => {
    const { window } = await createTestApp();

    const initialCount = window.document.querySelectorAll('#list li.item-todo').length;

    // 1. Multiline paste in normal mode with cancellation
    const multilineText = `- [ ] Clean room
- [ ] Buy groceries
- [ ] Call electrician`;

    dispatchPaste(window, window.document, multilineText);

    // Confirmation modal should appear
    await waitFor(() => window.document.getElementById('paste-confirm-modal') !== null);

    // Verify 3 items are listed
    const previewItems = window.document.querySelectorAll('#paste-items-list > div');
    assert.strictEqual(previewItems.length, 3);
    assert.ok(previewItems[0].textContent.includes('Clean room'));
    assert.ok(previewItems[1].textContent.includes('Buy groceries'));
    assert.ok(previewItems[2].textContent.includes('Call electrician'));

    // Cancel with Escape
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('paste-confirm-modal') === null);

    // Verify no new todos were created
    assert.strictEqual(window.document.querySelectorAll('#list li.item-todo').length, initialCount);

    // 2. Multiline paste and confirm
    dispatchPaste(window, window.document, multilineText);
    await waitFor(() => window.document.getElementById('paste-confirm-modal') !== null);

    // Confirm by pressing Enter
    pressKey(window, 'Enter');
    await waitFor(() => window.document.getElementById('paste-confirm-modal') === null);

    // Verify all 3 todos were created in the list
    await waitFor(() => {
      const todos = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return (
        todos.length === initialCount + 3 &&
        todos.some((t) => t.textContent.includes('Clean room')) &&
        todos.some((t) => t.textContent.includes('Buy groceries')) &&
        todos.some((t) => t.textContent.includes('Call electrician'))
      );
    });

    // 3. Batch undo restores list
    pressKey(window, 'u');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === initialCount);

    // 4. Multiline paste via add prompt ('a')
    const beforePromptCount = window.document.querySelectorAll('#list li.item-todo').length;
    pressKey(window, 'a');
    const prompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });

    const numberedList = `1. Alpha Task
2. Beta Task`;
    dispatchPaste(window, prompt, numberedList);

    await waitFor(() => window.document.getElementById('paste-confirm-modal') !== null);
    const confirmBtn = window.document.getElementById('paste-confirm-btn');
    assert.ok(confirmBtn);
    confirmBtn.click();
    await waitFor(() => window.document.getElementById('paste-confirm-modal') === null);

    await waitFor(() => {
      const todos = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return (
        todos.length === beforePromptCount + 2 &&
        todos.some((t) => t.textContent.includes('Alpha Task')) &&
        todos.some((t) => t.textContent.includes('Beta Task'))
      );
    });

    // 5. Multiline paste subtasks via 's'
    const initialSubsCount = window.document.querySelectorAll('#list li.item-subtask').length;

    // Select first todo
    pressKey(window, 'g');
    pressKey(window, 's');
    const subtaskPrompt = await waitFor(() => {
      const el = window.document.getElementById('prompt');
      return el && !el.hidden ? el : null;
    });

    const subtasksText = `Subtask One\nSubtask Two`;
    dispatchPaste(window, subtaskPrompt, subtasksText);

    await waitFor(() => window.document.getElementById('paste-confirm-modal') !== null);
    assert.ok(window.document.body.textContent.includes('subtask'));

    pressKey(window, 'Enter');
    await waitFor(() => window.document.getElementById('paste-confirm-modal') === null);

    await waitFor(() => {
      const subs = Array.from(window.document.querySelectorAll('#list li.item-subtask'));
      return (
        subs.length === initialSubsCount + 2 &&
        subs.some((s) => s.textContent.includes('Subtask One')) &&
        subs.some((s) => s.textContent.includes('Subtask Two'))
      );
    });
  });

  it('Flow 19: marks todo as done, selects below/top/itself, and j/k navigation is not reverted after delay', async () => {
    const { window } = await createTestApp();
    const selectedHas = (text) =>
      waitFor(() => window.document.querySelector('#list li.selected')?.textContent.includes(text));

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // Create 3 open todos sequentially using 'a' and 'o'
    pressKey(window, 'a');
    await submitPrompt(window, 'Flow19 Alpha');
    await selectedHas('Flow19 Alpha');

    pressKey(window, 'o');
    await submitPrompt(window, 'Flow19 Beta');
    await selectedHas('Flow19 Beta');

    pressKey(window, 'o');
    await submitPrompt(window, 'Flow19 Gamma');
    await selectedHas('Flow19 Gamma');

    // 1. Move up to Flow19 Alpha using 'k'
    pressKey(window, 'k');
    await selectedHas('Flow19 Beta');
    pressKey(window, 'k');
    await selectedHas('Flow19 Alpha');

    // 2. Mark Flow19 Alpha as done with 'x'
    // "the selected-task should be the one below if exists" -> Flow19 Beta
    pressKey(window, 'x');
    await selectedHas('Flow19 Beta');

    // 3. Move selection to Flow19 Gamma using 'j'
    pressKey(window, 'j');
    await selectedHas('Flow19 Gamma');

    // Wait 250ms to ensure all in-flight PATCH and load() calls complete
    await sleep(250);

    // Selection MUST remain on Flow19 Gamma, NOT jump to Flow19 Alpha (the done task)
    const selectedAfterDelay = window.document.querySelector('#list li.selected');
    assert.ok(selectedAfterDelay, 'Expected an item to remain selected');
    assert.ok(
      selectedAfterDelay.textContent.includes('Flow19 Gamma'),
      `Expected selection to stay on Flow19 Gamma after network/load delay, got: "${selectedAfterDelay.textContent}"`
    );

    // 4. Mark Flow19 Gamma as done with 'x'
    // Below Flow19 Gamma there are no open tasks; "or top" -> should select Flow19 Beta
    pressKey(window, 'x');
    await selectedHas('Flow19 Beta');

    // 5. Mark Flow19 Beta as done with 'x'
    // Below Flow19 Beta there are no open tasks; "or top" -> selects the open task above Flow19 Beta
    pressKey(window, 'x');
    await waitFor(() => {
      const sel = window.document.querySelector('#list li.selected');
      return sel && sel.textContent.includes('Beta Task');
    });

    // 6. Test single open task: "itself as last option"
    // Clear all todos
    const res = await window.api.request('GET', '/todos');
    for (const t of res.data) {
      await window.api.request('DELETE', `/todos/${t.id}`);
    }
    await window.api.request('POST', '/todos', { title: 'Solo Task' });
    pressKey(window, 'R'); // reload
    await selectedHas('Solo Task');

    // Mark Solo Task as done with 'x'
    // No open task below, no open task above -> "itself as last option"
    pressKey(window, 'x');
    await waitFor(() => {
      const sel = window.document.querySelector('#list li.selected');
      return sel && sel.textContent.includes('Solo Task') && sel.classList.contains('done');
    });
  });

  // Talks to the backend directly, bypassing the app and its latency.
  async function backendApi(method, endpoint, body) {
    const res = await backendFetch(method, endpoint, body);
    return res.json().catch(() => null);
  }

  async function resetTodos(titles = []) {
    for (const t of await backendApi('GET', '/todos')) await backendApi('DELETE', `/todos/${t.id}`);
    for (const title of titles) await backendApi('POST', '/todos', { title });
  }

  const selectedText = (window) => window.document.querySelector('#list li.selected')?.textContent || '';

  it('Flow 20: undo reverts a title edit', async () => {
    await resetTodos();
    const { window } = await createTestApp();
    await waitFor(() => window.document.getElementById('count'));

    pressKey(window, 'a');
    await submitPrompt(window, 'Flow20 Before');
    await waitFor(() => selectedText(window).includes('Flow20 Before'));

    pressKey(window, 'e');
    await submitPrompt(window, 'Flow20 After');
    await waitFor(async () => (await backendApi('GET', '/todos')).some((t) => t.title === 'Flow20 After'));

    pressKey(window, 'u');
    await waitFor(async () => (await backendApi('GET', '/todos')).some((t) => t.title === 'Flow20 Before'));
    await waitFor(() => selectedText(window).includes('Flow20 Before'));
  });

  it('Flow 21: moving twice before the backend answers moves the same todo and keeps it selected', async () => {
    await resetTodos(['Flow21 A', 'Flow21 B', 'Flow21 C']);
    const { window } = await createTestApp({ latency: 120 });
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 3);
    pressKey(window, 'g');
    await waitFor(() => selectedText(window).includes('Flow21 A'));

    pressKey(window, 'J');
    await sleep(30);
    assert.ok(selectedText(window).includes('Flow21 A'), `selection left the moved todo: "${selectedText(window)}"`);
    pressKey(window, 'J');
    await sleep(30);
    assert.ok(selectedText(window).includes('Flow21 A'), `selection left the moved todo: "${selectedText(window)}"`);

    await waitFor(async () => {
      const titles = (await backendApi('GET', '/todos')).map((t) => t.title);
      return titles.join() === 'Flow21 B,Flow21 C,Flow21 A';
    });
    await sleep(400);
    assert.ok(selectedText(window).includes('Flow21 A'));
  });

  it('Flow 22: undo pressed before the backend answers reverts the latest action', async () => {
    await resetTodos();
    const { window } = await createTestApp({ latency: 120 });
    await waitFor(() => window.document.getElementById('count'));

    pressKey(window, 'a');
    await submitPrompt(window, 'Flow22 Keep');
    await waitFor(async () => (await backendApi('GET', '/todos')).some((t) => t.title === 'Flow22 Keep'));
    await sleep(400);

    pressKey(window, 'x');
    await sleep(10);
    pressKey(window, 'u');

    await sleep(1000);
    const todos = await backendApi('GET', '/todos');
    const keep = todos.find((t) => t.title === 'Flow22 Keep');
    assert.ok(keep, 'undo removed the todo instead of reverting the toggle');
    assert.strictEqual(keep.done, false);
  });

  it('Flow 23: acting on a todo before the backend has created it applies to the real todo', async () => {
    await resetTodos();
    const { window } = await createTestApp({ latency: 150 });
    await waitFor(() => window.document.getElementById('count'));

    pressKey(window, 'a');
    await submitPrompt(window, 'Flow23 Fresh');
    await waitFor(() => selectedText(window).includes('Flow23 Fresh'), 100, 5);
    pressKey(window, 'x');

    await waitFor(async () => (await backendApi('GET', '/todos')).some((t) => t.title === 'Flow23 Fresh' && t.done), 2000);
  });

  it('Flow 24: settings show the app version and pass the proxy to the connection test and save', async () => {
    const { window, savedConfigs, connectionTests } = await createTestApp({ proxy: 'http://10.0.0.1:3128' });
    await waitFor(() => window.document.getElementById('count'));

    pressKey(window, 'c');
    const proxyInput = await waitFor(() => window.document.getElementById('cfg-proxy'));
    await waitFor(() => proxyInput.value === 'http://10.0.0.1:3128');
    assert.strictEqual(window.document.getElementById('config-version').textContent, 'v1.2.3');

    setInputValue(window, proxyInput, ' socks5://127.0.0.1:1080 ');
    setInputValue(window, window.document.getElementById('cfg-token'), 'secret');
    window.document.getElementById('btn-test-connection').click();
    await waitFor(() => connectionTests.length === 1);
    assert.strictEqual(connectionTests[0].proxy, 'socks5://127.0.0.1:1080');

    await waitFor(() => !window.document.getElementById('btn-save-config').disabled);
    window.document.getElementById('btn-save-config').click();
    await waitFor(() => savedConfigs.length === 1);
    assert.strictEqual(savedConfigs[0].proxy, 'socks5://127.0.0.1:1080');
    await waitFor(() => window.document.getElementById('config-modal') === null);
  });

  it('Flow 25: sanitizes markdown XSS, updates connection status & queued badge, uses inline tag delete confirm, and fixes attachment hint', async () => {
    await resetTodos(['XSS & Polish Task']);
    const todo = (await backendApi('GET', '/todos'))[0];
    await backendApi('PATCH', `/todos/${todo.id}`, {
      notes: 'Hello [docs](https://example.com) <img src=x onerror="alert(1)"><script>alert(2)</script>',
    });
    const tag = await backendApi('POST', '/tags', { name: 'temp-tag', color: '#7aa2f7' });

    const { window, triggerConnectionStatus, triggerDataChanged, uiStateStore } = await createTestApp({
      initialUiState: { selectedTagId: tag.id, collapsedTodoIds: [] },
    });

    await waitFor(() => window.document.getElementById('count')?.textContent.includes('#temp-tag'));
    // Switch back to All so our task appears
    pressKey(window, '1', { altKey: true });
    await waitFor(() => selectedText(window).includes('XSS & Polish Task'));
    assert.strictEqual(uiStateStore.selectedTagId, 'all');

    // Connection dot reacts to live SSE status
    const dot = window.document.getElementById('connection-dot');
    assert.ok(dot.className.includes('bg-success'));
    triggerConnectionStatus({ connected: false, reconnecting: true, error: 'reconnecting' });
    await waitFor(() => dot.title.includes('Reconnecting'));

    // Stale indicator appears while a prompt is open and data changes
    pressKey(window, 'a');
    await getPromptInput(window);
    triggerDataChanged();
    await waitFor(() => window.document.body.textContent.includes('updates queued'));
    await cancelPrompt(window);

    // Markdown XSS stripped + external links hardened
    pressKey(window, 'n');
    await waitFor(() => window.document.getElementById('description-modal') !== null);
    const mdBody = window.document.querySelector('.markdown-body');
    assert.ok(mdBody);
    assert.strictEqual(mdBody.querySelector('script'), null);
    assert.strictEqual(mdBody.querySelector('img')?.getAttribute('onerror'), null);
    const link = mdBody.querySelector('a');
    assert.strictEqual(link?.getAttribute('target'), '_blank');
    assert.strictEqual(link?.getAttribute('rel'), 'noopener noreferrer');
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('description-modal') === null);

    // Attachment hint says "Enter to open"
    pressKey(window, 'p');
    const attRow = await waitFor(() => window.document.querySelector('#list li.item-attachment'));
    assert.ok(attRow.textContent.includes('Enter to open'));
    assert.ok(attRow.title.includes('Enter'));

    // TagModal uses inline 2-step delete confirm instead of window.confirm
    pressKey(window, 'T');
    await waitFor(() => window.document.getElementById('tag-modal') !== null);
    const row = window.document.querySelector('#tag-modal [data-tag-name="temp-tag"]');
    assert.ok(row);
    const delBtn = row.querySelector('button[title="Delete tag"]');
    delBtn.click();
    await waitFor(() => row.textContent.includes('Delete?'));
    const yesBtn = Array.from(row.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Yes');
    yesBtn.click();
    await waitFor(() => !window.document.querySelector('#tag-modal [data-tag-name="temp-tag"]'));
    pressKey(window, 'Escape');
  });

  it('Flow 26: supports inline #tag creation, structured "/" filters, inline "E" edit, collapsible Completed divider with "D" clear, and interactive markdown checklists', async () => {
    await resetTodos([]);
    const { window, uiStateStore } = await createTestApp();
    await waitFor(() => window.document.getElementById('count')?.textContent === '0 open');

    // Inline #tag creation via 'a'
    pressKey(window, 'a');
    await submitPrompt(window, 'Ship API #backend #urgent');
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.some((it) => it.textContent.includes('Ship API') && it.textContent.includes('#backend') && it.textContent.includes('#urgent'));
    });

    // Inline edit with Shift+E saves on Enter
    await waitFor(() => selectedText(window).includes('Ship API'));
    pressKey(window, 'E');
    const inlineInput = await waitFor(() => window.document.querySelector('input.inline-edit-input'));
    setInputValue(window, inlineInput, 'Ship API v2');
    inlineInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.some((it) => it.textContent.includes('Ship API v2'));
    });

    // Attach file to selected todo and fold/unfold attachment with 'z'
    pressKey(window, 'p');
    await waitFor(() => window.document.querySelectorAll('#list li.item-attachment').length === 1);
    pressKey(window, 'z');
    await waitFor(() => window.document.querySelectorAll('#list li.item-attachment').length === 0);
    pressKey(window, 'z');
    await waitFor(() => window.document.querySelectorAll('#list li.item-attachment').length === 1);

    // Add a second untagged task with checklist notes
    pressKey(window, 'a');
    await submitPrompt(window, 'Checklist Task');
    await waitFor(() => selectedText(window).includes('Checklist Task'));
    const allTodos = await backendApi('GET', '/todos');
    const checklistTodo = allTodos.find((t) => t.title === 'Checklist Task');
    await backendApi('PATCH', `/todos/${checklistTodo.id}`, { notes: '- [ ] Verify build\n- [ ] Deploy release' });
    pressKey(window, 'R');
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items.find((it) => it.textContent.includes('Checklist Task'))?.textContent.includes('Verify build');
    });

    // Click interactive checkbox inside DescriptionModal View mode
    pressKey(window, 'n');
    await waitFor(() => window.document.getElementById('description-modal') !== null);
    assert.ok(window.document.getElementById('description-modal').textContent.includes('Created'));
    const cb = await waitFor(() => window.document.querySelector('#description-modal input[type="checkbox"][data-checkbox-index="0"]'));
    cb.click();
    await waitFor(async () => {
      const latest = (await backendApi('GET', '/todos')).find((t) => t.id === checklistTodo.id);
      return latest?.notes?.includes('- [x] Verify build');
    });
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('description-modal') === null);

    // Structured '/' filters
    pressKey(window, '/');
    await typePrompt(window, 'is:untagged has:notes');
    await waitFor(() => {
      const titles = Array.from(window.document.querySelectorAll('#list li.item-todo')).map((el) => el.textContent);
      return titles.length === 1 && titles[0].includes('Checklist Task');
    });
    await cancelPrompt(window);
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 2);

    // Complete 'Checklist Task', verify Completed (1) separator collapse & D/D clear + u undo
    const rowsBefore = Array.from(window.document.querySelectorAll('#list li.item-todo'));
    const targetIdx = rowsBefore.findIndex((el) => el.textContent.includes('Checklist Task'));
    rowsBefore[targetIdx].click();
    pressKey(window, 'x');

    const doneSep = await waitFor(() => window.document.querySelector('#list [role="separator"]'));
    assert.ok(doneSep.textContent.includes('Completed (1)'));
    // Toggle collapse on Completed divider
    doneSep.querySelector('button').click();
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 1);
    assert.strictEqual(uiStateStore.doneSectionCollapsed, true);
    doneSep.querySelector('button').click();
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 2);

    // Clear completed with double 'D' then undo with 'u'
    pressKey(window, 'D');
    await waitFor(() => window.document.getElementById('status')?.textContent.includes('Press D again'));
    pressKey(window, 'D');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 1);
    pressKey(window, 'u');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 2);
  });

  it('Flow 27: Command Palette (: / Ctrl+k), theme & density presets, Always-on-Top (P), Visual mode (v/V + batch ops), AI breakdown (B), prioritize deltas (r), and auto-tag', async () => {
    await resetTodos(['Task Alpha', 'Task Beta', 'Task Gamma']);
    for (const tag of await backendApi('GET', '/tags')) {
      await backendApi('DELETE', `/tags/${tag.id}`);
    }
    await backendApi('POST', '/tags', { name: 'work', color: '#7aa2f7' });

    const { window, getAlwaysOnTop, uiStateStore } = await createTestApp({
      prioritize: async (todos) => ({
        data: {
          order: [...todos].reverse().map((t) => t.id),
          reason: 'Prioritized Gamma first',
        },
      }),
      autoTag: async ({ todos }) => ({
        data: {
          assignments: todos[0] ? [{ todoId: todos[0].id, tags: ['work'] }] : [],
        },
      }),
    });

    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length === 3);

    // 1. Command Palette via ':' switches theme preset
    pressKey(window, ':');
    let paletteInput = await waitFor(() => window.document.getElementById('palette-input'));
    setInputValue(window, paletteInput, 'gruvbox');
    await waitFor(() => window.document.querySelector('[data-command-id="theme-gruvbox-dark"]'));
    paletteInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(() => window.document.getElementById('palette-modal') === null);
    assert.strictEqual(window.document.documentElement.dataset.theme, 'gruvbox-dark');

    // Command Palette via Ctrl+k switches density to compact
    pressKey(window, 'k', { ctrlKey: true });
    paletteInput = await waitFor(() => window.document.getElementById('palette-input'));
    setInputValue(window, paletteInput, 'compact');
    await waitFor(() => window.document.querySelector('[data-command-id="view-density"]'));
    paletteInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(() => window.document.getElementById('palette-modal') === null);
    assert.strictEqual(window.document.documentElement.dataset.density, 'compact');

    // 2. Always-on-Top toggle via 'P'
    pressKey(window, 'P');
    await waitFor(() => window.document.getElementById('btn-pin')?.textContent.includes('PINNED'));
    assert.strictEqual(window.document.getElementById('btn-pin').getAttribute('aria-pressed'), 'true');
    assert.strictEqual(getAlwaysOnTop(), true);
    pressKey(window, 'P');
    await waitFor(() => window.document.getElementById('btn-pin')?.textContent.trim() === 'PIN');
    assert.strictEqual(getAlwaysOnTop(), false);

    // 3. Visual multi-select ('v' + 'j') + batch toggle ('x') + undo ('u')
    pressKey(window, 'g');
    await waitFor(() => selectedText(window).includes('Task Alpha'));
    pressKey(window, 'v');
    pressKey(window, 'j');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo.visual-selected').length === 2);
    assert.ok(window.document.querySelector('footer')?.textContent.includes('VISUAL (2)'));

    pressKey(window, 'x');
    await waitFor(async () => {
      const all = await backendApi('GET', '/todos');
      return all.find((t) => t.title === 'Task Alpha')?.done && all.find((t) => t.title === 'Task Beta')?.done;
    });
    pressKey(window, 'u');
    await waitFor(async () => {
      const all = await backendApi('GET', '/todos');
      return !all.find((t) => t.title === 'Task Alpha')?.done && !all.find((t) => t.title === 'Task Beta')?.done;
    });

    // Visual batch tag ('v', 'j', 't') + undo ('u')
    pressKey(window, 'g');
    pressKey(window, 'v');
    pressKey(window, 'j');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo.visual-selected').length === 2);
    pressKey(window, 't');
    await waitFor(() => window.document.getElementById('tag-modal')?.textContent.includes('Apply tag to 2 selected tasks'));
    const workBatchBtn = Array.from(window.document.querySelectorAll('#tag-modal button')).find((b) =>
      b.textContent.includes('#work')
    );
    assert.ok(workBatchBtn);
    workBatchBtn.click();
    await waitFor(() => window.document.getElementById('tag-modal') === null);
    await waitFor(async () => {
      const all = await backendApi('GET', '/todos');
      return (
        all.find((t) => t.title === 'Task Alpha')?.tags?.some((x) => x.name === 'work') &&
        all.find((t) => t.title === 'Task Beta')?.tags?.some((x) => x.name === 'work')
      );
    });
    pressKey(window, 'u');
    await waitFor(async () => {
      const all = await backendApi('GET', '/todos');
      return all.every((t) => (t.tags || []).length === 0);
    });

    // Select all visible with 'V', exit with 'Escape'
    pressKey(window, 'V');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo.visual-selected').length === 3);
    pressKey(window, 'Escape');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo.visual-selected').length === 0);

    // 4. AI Breakdown modal ('B') + 1-step undo ('u')
    pressKey(window, 'g');
    await waitFor(() => selectedText(window).includes('Task Alpha'));
    pressKey(window, 'B');
    await waitFor(() =>
      Array.from(window.document.querySelectorAll('#breakdown-modal input[type="text"]')).some(
        (el) => el.value === 'Step 1 for Task Alpha'
      )
    );
    const confirmBtn = window.document.getElementById('btn-confirm-breakdown');
    assert.strictEqual(confirmBtn.disabled, false);
    confirmBtn.click();
    await waitFor(() => window.document.getElementById('breakdown-modal') === null);
    await waitFor(async () => {
      const alpha = (await backendApi('GET', '/todos')).find((t) => t.title === 'Task Alpha');
      return alpha?.subtasks?.length === 2;
    });
    pressKey(window, 'u');
    await waitFor(async () => {
      const alpha = (await backendApi('GET', '/todos')).find((t) => t.title === 'Task Alpha');
      return alpha?.subtasks?.length === 0;
    });

    // 5. AI Prioritize ('r') -> #ai-reorder-banner + .rank-delta badges + 1-step undo ('u')
    pressKey(window, 'r');
    const banner = await waitFor(() => window.document.getElementById('ai-reorder-banner'));
    assert.ok(banner.textContent.includes('Prioritized Gamma first'));
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items[0]?.textContent.includes('Task Gamma') && items[0]?.querySelector('.rank-delta')?.textContent.includes('↑2');
    });
    pressKey(window, 'u');
    await waitFor(() => {
      const items = Array.from(window.document.querySelectorAll('#list li.item-todo'));
      return items[0]?.textContent.includes('Task Alpha') && window.document.getElementById('ai-reorder-banner') === null;
    });

    // 6. AI Auto-Tag via Command Palette + 1-step undo ('u')
    pressKey(window, ':');
    paletteInput = await waitFor(() => window.document.getElementById('palette-input'));
    setInputValue(window, paletteInput, 'auto-tag');
    await waitFor(() => window.document.querySelector('[data-command-id="ai-auto-tag"]'));
    paletteInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(() => window.document.getElementById('palette-modal') === null);
    await waitFor(async () => {
      const alpha = (await backendApi('GET', '/todos')).find((t) => t.title === 'Task Alpha');
      return alpha?.tags?.some((x) => x.name === 'work');
    });
    pressKey(window, 'u');
    await waitFor(async () => {
      const alpha = (await backendApi('GET', '/todos')).find((t) => t.title === 'Task Alpha');
      return (alpha?.tags || []).length === 0;
    });
    assert.strictEqual(uiStateStore.theme, 'gruvbox-dark');
    assert.strictEqual(uiStateStore.density, 'compact');
  });

  it('Flow 28: archives and un-archives tags with default visibility hidden, collapsible toggle, and undo', async () => {
    const { window } = await createTestApp();

    // Ensure at least one todo exists
    pressKey(window, 'a');
    await submitPrompt(window, 'Task for tag archiving test');
    await waitFor(() => window.document.querySelectorAll('#list li.item-todo').length > 0);

    // 1. Open tag modal ('T') and create a tag 'legacy-proj'
    pressKey(window, 'T');
    await waitFor(() => window.document.getElementById('tag-modal') !== null);

    const tagInput = await waitFor(() =>
      window.document.querySelector('#tag-modal input[placeholder*="tag-name"]')
    );
    setInputValue(window, tagInput, 'legacy-proj');
    const addTagBtn = window.document.querySelector('#tag-modal form button[type="submit"]');
    addTagBtn.click();

    // Verify tag appears in active list and TagNav
    await waitFor(() => window.document.querySelector('[data-tag-name="legacy-proj"]'));
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-modal') === null);
    await waitFor(() => {
      const tabs = Array.from(window.document.querySelectorAll('.tag-nav-container button'));
      return tabs.some((b) => b.textContent.includes('#legacy-proj'));
    });

    // 2. Re-open 'T' modal and click Archive on 'legacy-proj'
    pressKey(window, 'T');
    await waitFor(() => window.document.getElementById('tag-modal') !== null);
    const tagRow = await waitFor(() => window.document.querySelector('[data-tag-name="legacy-proj"]'));
    const archiveBtn = tagRow.querySelector('button[title^="Archive tag"]');
    assert.ok(archiveBtn);
    archiveBtn.click();

    // 3. Verify archived tag is immediately hidden from active list and from default view
    const archivedSectionBtn = await waitFor(() => {
      const btns = Array.from(window.document.querySelectorAll('#tag-modal button'));
      return btns.find((b) => b.textContent.includes('Archived Tags'));
    });
    assert.ok(archivedSectionBtn);
    assert.ok(archivedSectionBtn.textContent.includes('show'));
    assert.strictEqual(window.document.querySelector('#tag-modal [data-tag-name="legacy-proj"]'), null);

    // Close modal and verify TagNav does not show the archived tag
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-modal') === null);
    const navTabsAfterArchive = Array.from(window.document.querySelectorAll('.tag-nav-container button'));
    assert.strictEqual(navTabsAfterArchive.some((b) => b.textContent.includes('#legacy-proj')), false);

    // 4. Open modal, expand Archived Tags section, and click Unarchive
    pressKey(window, 'T');
    await waitFor(() => window.document.getElementById('tag-modal') !== null);
    const toggleArchivedBtn = await waitFor(() => {
      const btns = Array.from(window.document.querySelectorAll('#tag-modal button'));
      return btns.find((b) => b.textContent.includes('Archived Tags'));
    });
    toggleArchivedBtn.click();

    // Verify archived tag is now visible in the expanded archived section
    const unarchiveBtn = await waitFor(() => {
      const archivedRow = window.document.querySelector('#tag-modal [data-tag-name="legacy-proj"]');
      return archivedRow ? archivedRow.querySelector('button[title^="Unarchive tag"]') : null;
    });
    assert.ok(unarchiveBtn);
    unarchiveBtn.click();

    // 5. Verify tag returns to active list
    await waitFor(() => {
      const activeRows = Array.from(window.document.querySelectorAll('#tag-modal [data-tag-name="legacy-proj"]'));
      return activeRows.length > 0;
    });

    // Close modal and verify TagNav has restored the tag
    pressKey(window, 'Escape');
    await waitFor(() => window.document.getElementById('tag-modal') === null);
    await waitFor(() => {
      const tabs = Array.from(window.document.querySelectorAll('.tag-nav-container button'));
      return tabs.some((b) => b.textContent.includes('#legacy-proj'));
    });

    // 6. Test undo reverts the unarchive
    pressKey(window, 'u');
    await waitFor(() => {
      const tabs = Array.from(window.document.querySelectorAll('.tag-nav-container button'));
      return !tabs.some((b) => b.textContent.includes('#legacy-proj'));
    });
  });

  it('Flow 29: creates workspaces in Settings and switches backends via w, Ctrl+1..9, [, ], Ctrl+b w, and Command Palette with isolated state and undo', async () => {
    const port2 = await findFreePort();
    const backend2 = await startBackend(port2);
    try {
      await resetTodos(['Personal Task One']);
      await fetch(`${backend2.baseUrl}/api/todos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Work Task Alpha' }),
      });

      const { window } = await createTestApp();
      await waitFor(() => selectedText(window).includes('Personal Task One'));
      assert.ok(window.document.getElementById('btn-workspace').textContent.includes('Default'));

      // 1. Open Settings ('c'), rename Default -> Personal, add a second workspace 'Work' pointing to backend2, and save
      pressKey(window, 'c');
      const nameInput = await waitFor(() => window.document.getElementById('cfg-workspace-name'));
      setInputValue(window, nameInput, 'Personal');

      window.document.getElementById('btn-add-workspace').click();
      await waitFor(() => window.document.getElementById('cfg-workspace-name').value === 'Workspace 2');
      setInputValue(window, window.document.getElementById('cfg-workspace-name'), 'Work');
      setInputValue(window, window.document.getElementById('cfg-base-url'), backend2.baseUrl);
      setInputValue(window, window.document.getElementById('cfg-token'), 'test-token');

      window.document.getElementById('btn-save-config').click();
      await waitFor(() => window.document.getElementById('config-modal') === null);
      await waitFor(() => window.document.getElementById('btn-workspace').textContent.includes('Work'));
      await waitFor(() => selectedText(window).includes('Work Task Alpha'));
      assert.strictEqual(selectedText(window).includes('Personal Task One'), false);

      // Add a todo in Work so Work has an undo entry, then switch back to Personal and verify undo is isolated
      pressKey(window, 'a');
      await submitPrompt(window, 'Work Temp Task');
      await waitFor(() => selectedText(window).includes('Work Temp Task'));

      // 2. Jump to workspace 1 via Ctrl+1 -> Personal
      pressKey(window, '1', { ctrlKey: true });
      await waitFor(() => window.document.getElementById('btn-workspace').textContent.includes('Personal'));
      await waitFor(() => selectedText(window).includes('Personal Task One'));

      // Pressing 'u' in Personal must NOT undo Work's task creation
      pressKey(window, 'u');
      await sleep(80);
      const workTodosAfterU = await (await fetch(`${backend2.baseUrl}/api/todos`)).json();
      assert.ok(workTodosAfterU.some((t) => t.title === 'Work Temp Task'));

      // 3. Cycle forward with ']' -> Work, and backward with '[' -> Personal
      pressKey(window, ']');
      await waitFor(() => window.document.getElementById('btn-workspace').textContent.includes('Work'));
      await waitFor(() => selectedText(window).includes('Work Task Alpha'));

      pressKey(window, '[');
      await waitFor(() => window.document.getElementById('btn-workspace').textContent.includes('Personal'));
      await waitFor(() => selectedText(window).includes('Personal Task One'));

      // 4. Open Workspace Switcher via 'w', search 'Work', press Enter
      pressKey(window, 'w');
      const wsInput = await waitFor(() => window.document.getElementById('workspace-search-input'));
      setInputValue(window, wsInput, 'Work');
      await sleep(20);
      wsInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await waitFor(() => window.document.getElementById('workspace-modal') === null);
      await waitFor(() => window.document.getElementById('btn-workspace').textContent.includes('Work'));

      // 5. Open Workspace Switcher via Ctrl+b then w, press Escape, then switch via Command Palette
      pressKey(window, 'b', { ctrlKey: true });
      await waitFor(() => window.document.body.textContent.includes('PREFIX MODE'));
      pressKey(window, 'w');
      await waitFor(() => window.document.getElementById('workspace-modal') !== null);
      pressKey(window, 'Escape');
      await waitFor(() => window.document.getElementById('workspace-modal') === null);

      pressKey(window, ':');
      const palInput = await waitFor(() => window.document.getElementById('palette-input'));
      setInputValue(window, palInput, 'Workspace: Personal');
      await sleep(20);
      palInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await waitFor(() => window.document.getElementById('btn-workspace').textContent.includes('Personal'));
      await waitFor(() => selectedText(window).includes('Personal Task One'));
    } finally {
      backend2.stop();
    }
  });

  it('Flow 30: reorders tags via drag-hold-drop in TagNav and drag/keyboard in TagModal with undo and Escape cancel', async () => {
    const { window } = await createTestApp();

    const makePointerEvent = (type, { clientX = 0, clientY = 0, pointerId = 1, pointerType = 'mouse', button = 0 } = {}) =>
      new window.PointerEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button, pointerId, pointerType });

    // Create three fresh tags via API and refresh
    for (const name of ['drag-alpha', 'drag-beta', 'drag-gamma']) {
      const res = await window.api.request('POST', '/tags', { name, color: '#7aa2f7' });
      assert.strictEqual(res.status, 201);
    }
    pressKey(window, 'R');

    const getNavTagButtons = () =>
      Array.from(window.document.querySelectorAll('.tag-nav-container .tag-reorder-item'));
    const getNavTagNames = () =>
      getNavTagButtons().map((b) => b.textContent.match(/#([a-z0-9-]+)/)?.[1]);

    await waitFor(() => getNavTagNames().includes('drag-gamma'));
    const initialOrder = getNavTagNames();
    const totalTags = initialOrder.length;
    assert.ok(totalTags >= 3);
    const lastIdx = totalTags - 1;
    const lastTagName = initialOrder[lastIdx];

    // Stub bounding rects horizontally for TagNav items so layout-midpoint detection works in jsdom
    const navList = window.document.querySelector('.tag-nav-container .tag-reorder-list');
    navList.getBoundingClientRect = () => ({
      left: 0,
      right: 100 + totalTags * 90,
      top: 0,
      bottom: 40,
      width: 100 + totalTags * 90,
      height: 40,
    });
    const stubNavRects = () => {
      getNavTagButtons().forEach((el, idx) => {
        const left = 80 + idx * 90;
        el.getBoundingClientRect = () => ({
          left,
          right: left + 80,
          top: 6,
          bottom: 34,
          width: 80,
          height: 28,
        });
      });
    };
    stubNavRects();

    // 1. Hold-and-drag last tag (#drag-gamma) to slot 0 (before first tag, x=90) and drop
    const gammaBtn = getNavTagButtons()[lastIdx];
    const gammaStartX = 80 + lastIdx * 90 + 40;
    gammaBtn.dispatchEvent(makePointerEvent('pointerdown', { clientX: gammaStartX, clientY: 20 }));
    await waitFor(() => gammaBtn.getAttribute('data-arming') === 'true');

    // Wait for hold delay (180ms) to lift the tag
    await waitFor(() => gammaBtn.getAttribute('data-dragging') === 'true');
    assert.ok(window.document.documentElement.classList.contains('is-reordering-tag'));

    // Drag over left edge of first tag -> drop marker appears
    window.document.dispatchEvent(makePointerEvent('pointermove', { clientX: 90, clientY: 20 }));
    assert.strictEqual(navList.dataset.drop, 'horizontal');

    // Release to drop -> #drag-gamma moves to index 0
    window.document.dispatchEvent(makePointerEvent('pointerup', { clientX: 90, clientY: 20 }));

    const expectedAfterDrag = [lastTagName, ...initialOrder.slice(0, lastIdx)];
    await waitFor(() => getNavTagNames().join(',') === expectedAfterDrag.join(','));
    assert.strictEqual(navList.dataset.drop, undefined);
    assert.strictEqual(window.document.documentElement.classList.contains('is-reordering-tag'), false);

    // 2. Escape cancels an in-flight drag without reordering
    stubNavRects();
    const firstBtn = getNavTagButtons()[0];
    firstBtn.dispatchEvent(makePointerEvent('pointerdown', { clientX: 120, clientY: 20 }));
    await waitFor(() => firstBtn.getAttribute('data-dragging') === 'true');
    window.document.dispatchEvent(makePointerEvent('pointermove', { clientX: gammaStartX + 30, clientY: 20 }));
    assert.strictEqual(navList.dataset.drop, 'horizontal');
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    await waitFor(() => firstBtn.getAttribute('data-dragging') === null);
    assert.deepStrictEqual(getNavTagNames(), expectedAfterDrag);

    // 3. Undo ('u') restores original tag order
    pressKey(window, 'u');
    await waitFor(() => getNavTagNames().join(',') === initialOrder.join(','));

    // 4. Open TagModal and test drag handle + keyboard grab-move-drop + Escape cancel without closing modal
    pressKey(window, 'T');
    await waitFor(() => window.document.getElementById('tag-modal') !== null);

    const getModalRows = () => Array.from(window.document.querySelectorAll('#tag-modal .tag-row[data-tag-id]'));
    const getModalNames = () => getModalRows().map((r) => r.getAttribute('data-tag-name'));
    const getModalHandles = () => Array.from(window.document.querySelectorAll('#tag-modal .tag-drag-handle'));
    await waitFor(() => getModalHandles().length === totalTags);

    const modalList = window.document.querySelector('#tag-modal .tag-reorder-list');
    const modalScroll = modalList.closest('.overflow-y-auto');
    const modalHeight = 120 + totalTags * 44;
    const modalRect = () => ({ left: 20, right: 420, top: 100, bottom: 100 + modalHeight, width: 400, height: modalHeight });
    modalList.getBoundingClientRect = modalRect;
    if (modalScroll) modalScroll.getBoundingClientRect = modalRect;
    getModalRows().forEach((el, idx) => {
      const top = 110 + idx * 44;
      el.getBoundingClientRect = () => ({ left: 24, right: 416, top, bottom: top + 38, width: 392, height: 38 });
    });

    // Drag first tag via handle down below the last tag
    const firstModalHandle = getModalHandles()[0];
    const dropBottomY = 110 + lastIdx * 44 + 34;
    firstModalHandle.dispatchEvent(makePointerEvent('pointerdown', { clientX: 40, clientY: 129 }));
    await waitFor(() => getModalRows()[0].getAttribute('data-dragging') === 'true');
    window.document.dispatchEvent(makePointerEvent('pointermove', { clientX: 40, clientY: dropBottomY }));
    assert.strictEqual(modalList.dataset.drop, 'vertical');
    window.document.dispatchEvent(makePointerEvent('pointerup', { clientX: 40, clientY: dropBottomY }));

    const expectedAfterModalDrag = [...initialOrder.slice(1), initialOrder[0]];
    await waitFor(() => getModalNames().join(',') === expectedAfterModalDrag.join(','));

    // Keyboard grab-move-drop on first handle: Space -> ArrowDown -> Escape cancels without closing TagModal
    const firstHandleAfter = getModalHandles()[0];
    firstHandleAfter.focus();
    firstHandleAfter.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    await waitFor(() => firstHandleAfter.getAttribute('aria-pressed') === 'true');
    firstHandleAfter.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    const expectedSwapped = [expectedAfterModalDrag[1], expectedAfterModalDrag[0], ...expectedAfterModalDrag.slice(2)];
    await waitFor(() => getModalNames().join(',') === expectedSwapped.join(','));

    // Escape cancels keyboard grab and restores order without closing TagModal
    getModalHandles()[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await waitFor(() => getModalNames().join(',') === expectedAfterModalDrag.join(','));
    assert.ok(window.document.getElementById('tag-modal'), 'TagModal must stay open when Escape cancels keyboard reorder');
  });
});

