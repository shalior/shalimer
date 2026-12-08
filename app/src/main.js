// Main process: manages config, backend connection, and the main window.
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, session, screen } = require('electron');

// Wayland / Hyprland ozone flags for smooth native rendering on Linux
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
}

const { spawn } = require('node:child_process');
const { parseArgs } = require('node:util');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { createParser } = require('eventsource-parser');
const {
  normalizeConfig,
  serializeConfig,
  getActiveWorkspace,
  setActiveWorkspace,
  extractWorkspaceUiState,
  mergeWorkspaceUiState,
} = require('./context/workspaceConfig.js');

const home = os.homedir();
const configDir = path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'shalimer');
const stateDir = path.join(process.env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'shalimer');
const dataDir = path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'shalimer');
const attachmentsFile = path.join(dataDir, 'attachments.json');
const uiStateFile = path.join(stateDir, 'ui-state.json');

const UI_STATE_DEFAULTS = {
  selectedTagId: 'all',
  collapsedTodoIds: [],
  doneSectionCollapsed: false,
};

function readRawUiState() {
  try {
    return JSON.parse(fs.readFileSync(uiStateFile, 'utf8'));
  } catch {
    return {};
  }
}

function getWorkspaceUiState(wsId) {
  return extractWorkspaceUiState(readRawUiState(), wsId, UI_STATE_DEFAULTS);
}

function writeUiState(patch, wsId = activeWorkspaceId()) {
  try {
    const nextRaw = mergeWorkspaceUiState(readRawUiState(), patch, wsId);
    fs.mkdirSync(path.dirname(uiStateFile), { recursive: true });
    fs.writeFileSync(uiStateFile, JSON.stringify(nextRaw, null, 2) + '\n', 'utf8');
    return getWorkspaceUiState(wsId);
  } catch (err) {
    console.error('Failed to write UI state file:', err);
    return {};
  }
}

function readAllAttachmentsRaw() {
  try {
    const raw = JSON.parse(fs.readFileSync(attachmentsFile, 'utf8'));
    if (raw && typeof raw === 'object' && raw.byWorkspace && typeof raw.byWorkspace === 'object') {
      return raw;
    }
    if (raw && typeof raw === 'object' && Object.keys(raw).length > 0) {
      return { version: 2, byWorkspace: { [activeWorkspaceId()]: raw } };
    }
    return { version: 2, byWorkspace: {} };
  } catch {
    return { version: 2, byWorkspace: {} };
  }
}

function readAttachments(wsId = activeWorkspaceId()) {
  const all = readAllAttachmentsRaw();
  return all.byWorkspace[wsId] || {};
}

function writeAttachments(data, wsId = activeWorkspaceId()) {
  try {
    const all = readAllAttachmentsRaw();
    const next = {
      version: 2,
      byWorkspace: {
        ...all.byWorkspace,
        [wsId]: data || {},
      },
    };
    fs.mkdirSync(path.dirname(attachmentsFile), { recursive: true });
    fs.writeFileSync(attachmentsFile, JSON.stringify(next, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.error('Failed to write attachments file:', err);
  }
}

const DEFAULT_CONFIG = {
  baseUrl: 'http://127.0.0.1:8000',
  autoSpawn: false,
  token: '',
  proxy: '',
  hideDone: false,
  theme: 'tokyo-night',
  density: 'comfortable',
  ai: { url: 'https://api.openai.com/v1', key: '', model: 'gpt-4o-mini' },
};

function withDefaults(cfg) {
  return normalizeConfig(cfg, DEFAULT_CONFIG);
}

function normalizeBaseUrl(url) {
  return url.replace(/\/+$/, '');
}

// HTTP in this file goes through a Chromium session instead of Node's fetch, so
// the proxy set on the session applies. This shadows the global fetch.
function sessionFetch(ses, input, init) {
  return ses.fetch(input, { cache: 'no-store', ...init });
}
const fetch = (input, init) => sessionFetch(session.defaultSession, input, init);

const PROXY_SCHEMES = new Set(['socks5:', 'socks4:', 'http:', 'https:']);

// Turns the configured proxy into Chromium proxy rules ('' for none). Chromium
// cannot log in to a SOCKS proxy, so credentials are rejected rather than dropped.
function parseProxy(proxy) {
  if (!proxy) return '';
  const u = URL.parse(proxy);
  const valid = u && PROXY_SCHEMES.has(u.protocol) && u.hostname;
  const extras = valid && (u.username || u.password || u.search || u.hash || u.pathname.length > 1);
  if (!valid || extras) {
    throw new Error(`Proxy must look like socks5://host:port or http://host:port (got "${proxy}").`);
  }
  return `${u.protocol}//${u.host}`;
}

async function useProxy(ses, rules) {
  await ses.setProxy(rules ? { mode: 'fixed_servers', proxyRules: rules } : { mode: 'direct' });
  // Open connections would otherwise keep going around the new proxy.
  await ses.closeAllConnections();
}

function expandHome(p) {
  if (p === '~') return home;
  if (p.startsWith('~/')) return path.join(home, p.slice(2));
  return p;
}

function resolveConfigFile() {
  const { values } = parseArgs({
    args: process.argv.slice(1),
    options: { config: { type: 'string', short: 'c' } },
    strict: false,
    allowPositionals: true,
  });
  const file = process.env.SHALIMER_CONFIG || values.config;
  if (file) return path.resolve(expandHome(file));
  return path.join(configDir, 'config.json');
}

const configFile = resolveConfigFile();

// Returns null when the file is missing or unreadable.
function readConfigFile() {
  try {
    return JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Failed to read config file at ${configFile}:`, err);
    return null;
  }
}

function writeConfigFile(cfg) {
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
}

function resolveBackendCommand() {
  if (process.env.SHALIMER_BACKEND) {
    return [process.env.SHALIMER_BACKEND];
  }
  const bundled = path.join(process.resourcesPath, 'shalimer-backend');
  if (app.isPackaged && fs.existsSync(bundled)) {
    return [bundled];
  }
  const compiledBinary = path.join(__dirname, '..', '..', 'backend', 'dist', 'shalimer-backend');
  if (fs.existsSync(compiledBinary)) {
    return [compiledBinary];
  }
  const bun = process.env.BUN_BINARY || 'bun';
  const mainTs = path.join(__dirname, '..', '..', 'backend', 'src', 'main.ts');
  return [bun, mainTs];
}

function getMcpCommand() {
  const cmd = resolveBackendCommand();
  return `${cmd.join(' ')} mcp`;
}

let backend = null;
let currentConfig = null;
let ai = null; // built on first use from currentConfig.ai
let activeBaseUrl = '';
let activeToken = '';
let activeProxy = null; // proxy rules set on the default session, null before the first config

function activeWorkspaceId() {
  return currentConfig?.activeWorkspaceId || 'default';
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function stopBackend() {
  backend?.kill();
  backend = null;
}

async function waitForBackend(tries = 100) {
  // Stop polling as soon as the backend process dies.
  let exited = false;
  const onExit = () => { exited = true; };
  backend.once('exit', onExit);
  backend.once('error', onExit);
  try {
    for (let i = 0; i < tries && !exited; i++) {
      try {
        const res = await fetch(`${activeBaseUrl}/up`);
        if (res.ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
  } finally {
    backend?.removeListener('exit', onExit);
    backend?.removeListener('error', onExit);
  }
  throw new Error(`The backend did not start. See log at ${path.join(stateDir, 'backend.log')}`);
}

async function startLocalBackend(portOverride) {
  stopBackend();
  fs.mkdirSync(stateDir, { recursive: true });

  const port = portOverride || await freePort();
  activeBaseUrl = `http://127.0.0.1:${port}`;
  if (!activeToken) {
    activeToken = crypto.randomBytes(24).toString('hex');
  }

  const [bin, ...args] = resolveBackendCommand();
  const logFd = fs.openSync(path.join(stateDir, 'backend.log'), 'a');

  backend = spawn(bin, [...args, 'serve', '--host=127.0.0.1', `--port=${port}`], {
    env: {
      ...process.env,
      APP_TOKENS: activeToken,
    },
    stdio: ['ignore', logFd, logFd],
  });
  fs.closeSync(logFd);

  await waitForBackend();
}

// Settings that require a backend restart/reconnect when they change.
function backendKey(cfg) {
  const ws = getActiveWorkspace(cfg, DEFAULT_CONFIG);
  return JSON.stringify([ws.id, ws.autoSpawn, ws.baseUrl, ws.token]);
}

async function applyConfig(cfg) {
  const normalized = withDefaults(cfg);
  const ws = getActiveWorkspace(normalized, DEFAULT_CONFIG);
  const unchanged =
    currentConfig &&
    backendKey(currentConfig) === backendKey(normalized) &&
    (!ws.autoSpawn || backend);
  if (JSON.stringify(currentConfig?.ai) !== JSON.stringify(normalized.ai)) ai = null;
  currentConfig = normalized;
  // Closing the old connections also makes the event stream reconnect through the new proxy.
  const proxy = parseProxy(ws.proxy);
  if (proxy !== activeProxy) {
    await useProxy(session.defaultSession, proxy);
    activeProxy = proxy;
  }
  if (unchanged) return;
  stopEvents();
  activeToken = ws.token || '';

  if (ws.autoSpawn) {
    let port = null;
    try {
      const u = new URL(ws.baseUrl);
      if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.port) {
        port = parseInt(u.port, 10);
      }
    } catch {}
    await startLocalBackend(port);
  } else {
    stopBackend();
    activeBaseUrl = normalizeBaseUrl(ws.baseUrl);
  }
  startEvents();
}

// Live updates: follow the backend's /api/events stream and tell the renderer
// to reload when data changes. The backend pings every 25s, so a silent
// connection is treated as dead. Every (re)connect also triggers a reload, so
// changes made while disconnected are not missed.
const EVENTS_IDLE_TIMEOUT_MS = 60_000;
const EVENTS_MAX_RETRY_MS = 30_000;
let eventsController = null;
let lastConnectionStatus = { connected: false, reconnecting: false, error: '' };

function notifyDataChanged() {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('data:changed');
}

function notifyConnectionStatus(next) {
  lastConnectionStatus = { ...lastConnectionStatus, ...next };
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('connection:status', lastConnectionStatus);
  }
}

function stopEvents() {
  eventsController?.abort();
  eventsController = null;
  notifyConnectionStatus({ connected: false, reconnecting: false, error: '' });
}

// Callers stop the previous stream first (see applyConfig).
function startEvents() {
  if (!activeBaseUrl) {
    notifyConnectionStatus({ connected: false, reconnecting: false, error: '' });
    return;
  }
  eventsController = new AbortController();
  followEvents(activeBaseUrl, activeToken, eventsController.signal);
}

async function followEvents(baseUrl, token, signal) {
  const headers = authHeaders(token, { Accept: 'text/event-stream' });
  let retryMs = 1000;

  while (!signal.aborted) {
    const connection = new AbortController();
    let idleTimer = null;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => connection.abort(), EVENTS_IDLE_TIMEOUT_MS);
    };
    try {
      notifyConnectionStatus({ connected: false, reconnecting: true, error: lastConnectionStatus.error || '' });
      resetIdle();
      const res = await fetch(`${baseUrl}/api/events`, {
        headers,
        signal: AbortSignal.any([signal, connection.signal]),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      retryMs = 1000;
      notifyConnectionStatus({ connected: true, reconnecting: false, error: '' });
      notifyDataChanged();
      const parser = createParser({
        onEvent: (event) => {
          if (event.event === 'change') notifyDataChanged();
        },
      });
      const decoder = new TextDecoder();
      for await (const chunk of res.body) {
        resetIdle();
        parser.feed(decoder.decode(chunk, { stream: true }));
      }
      if (!signal.aborted) {
        notifyConnectionStatus({ connected: false, reconnecting: true, error: '' });
      }
    } catch (err) {
      if (!signal.aborted) {
        notifyConnectionStatus({
          connected: false,
          reconnecting: true,
          error: err?.message || 'Disconnected',
        });
      }
    } finally {
      clearTimeout(idleTimer);
    }
    await sleep(retryMs, undefined, { signal }).catch(() => {});
    retryMs = Math.min(retryMs * 2, EVENTS_MAX_RETRY_MS);
  }
}

// Calls the backend REST API and resolves to {data} or {error}.
function authHeaders(token, headers) {
  return token ? { ...headers, Authorization: `Bearer ${token}` } : headers;
}

async function request(baseUrl, token, method, url, body, signal, fetchFn = fetch) {
  const headers = authHeaders(token, {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  });
  try {
    const res = await fetchFn(`${baseUrl}/api${url}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) return { error: data?.message || `Request failed (${res.status})`, status: res.status };
    return { data };
  } catch (err) {
    return { error: `Failed to connect to backend (${baseUrl}): ${err.message}` };
  }
}

// IPC: Renderer requests todo API via the main process.
ipcMain.handle('api', (_event, method, url, body) => {
  if (!activeBaseUrl) {
    return { error: 'Backend is not configured. Press c to configure.' };
  }
  return request(activeBaseUrl, activeToken, method, url, body);
});

ipcMain.handle('info', () => ({
  mcpCommand: getMcpCommand(),
  version: app.getVersion(),
  connectionStatus: lastConnectionStatus,
}));

ipcMain.handle('uiState:get', () => getWorkspaceUiState(activeWorkspaceId()));
ipcMain.handle('uiState:save', (_event, patch) => writeUiState(patch || {}));

// IPC: Local document attachments handlers.
ipcMain.handle('attachments:get-all', () => readAttachments());

ipcMain.handle('attachments:pick', async () => {
  const win = BrowserWindow.getFocusedWindow();
  const res = await dialog.showOpenDialog(win, {
    title: 'Select Document to Attach',
    properties: ['openFile', 'multiSelections'],
  });
  return res.canceled ? [] : res.filePaths;
});

ipcMain.handle('attachments:add', (_event, todoId, filePaths) => {
  const all = readAttachments();
  const key = String(todoId);
  const list = all[key] || [];
  for (const fp of filePaths) {
    const id = 'att_' + crypto.randomBytes(6).toString('hex');
    const name = path.basename(fp);
    list.push({ id, name, path: fp, added_at: new Date().toISOString() });
  }
  all[key] = list;
  writeAttachments(all);
  return all;
});

ipcMain.handle('attachments:remove', (_event, todoId, attachmentId) => {
  const all = readAttachments();
  const key = String(todoId);
  if (all[key]) {
    all[key] = all[key].filter((a) => a.id !== attachmentId);
    if (all[key].length === 0) delete all[key];
    writeAttachments(all);
  }
  return all;
});

ipcMain.handle('attachments:save-all', (_event, data) => {
  writeAttachments(data);
  return true;
});

ipcMain.handle('attachments:open', async (_event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) {
    return { error: 'Invalid attachment path.' };
  }
  const all = readAttachments();
  const isRegistered = Object.values(all).some(
    (list) => Array.isArray(list) && list.some((att) => att?.path === filePath),
  );
  if (!isRegistered) {
    return { error: 'Attachment is not registered in the current workspace.' };
  }
  try {
    const err = await shell.openPath(filePath);
    if (err) return { error: err };
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

// IPC: the sandboxed renderer has no clipboard access, so copies go through main.
ipcMain.handle('clipboard:write', (_event, text) => {
  clipboard.writeText(text);
  return true;
});

ipcMain.handle('clipboard:read', () => {
  return clipboard.readText();
});

// IPC: AI calls run here, against the LLM in the client config, so the key
// never reaches the renderer. Errors come back as {error} like 'api'.
async function aiCall(fn) {
  if (!currentConfig) {
    return { error: 'AI is not configured. Press c to configure.' };
  }
  try {
    ai ??= require('./ai').createAi(currentConfig.ai, fetch);
    return { data: await fn(ai) };
  } catch (err) {
    return { error: err.message };
  }
}

ipcMain.handle('ai:prioritize', (_event, todos) => aiCall((ai) => ai.prioritize(todos)));
ipcMain.handle('ai:fix-grammar', (_event, todo) => aiCall((ai) => ai.fixGrammar(todo)));
ipcMain.handle('ai:breakdown', (_event, todo) => aiCall((ai) => ai.breakdown(todo)));
ipcMain.handle('ai:auto-tag', (_event, payload) => aiCall((ai) => ai.autoTag(payload)));

// Omarchy live theme reader & watcher (~/.local/state/omarchy/current/theme)
const { readOmarchyTheme, watchOmarchyTheme } = require('./omarchyTheme');
let omarchyThemeWatcher = null;

function startOmarchyThemeWatcher() {
  if (omarchyThemeWatcher) return;
  omarchyThemeWatcher = watchOmarchyTheme((theme) => {
    for (const win of BrowserWindow.getAllWindows()) {
      try {
        win.webContents.send('theme:changed', theme);
      } catch {}
    }
  });
}

ipcMain.handle('theme:get', () => readOmarchyTheme());
ipcMain.handle('window:set-always-on-top', (event, pinned) => {
  const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getAllWindows()[0];
  const next = Boolean(pinned);
  if (win) win.setAlwaysOnTop(next);
  writeUiState({ alwaysOnTop: next });
  return next;
});

ipcMain.handle('config:get', () => {
  const cfg = readConfigFile();
  return { path: configFile, exists: cfg !== null, config: withDefaults(cfg) };
});

// Goes through the same request path as the app, so a wrong token fails too.
// It uses its own session so the unsaved proxy can be tried without applying it.
ipcMain.handle('config:test', async (_event, { baseUrl, token, proxy }) => {
  const ses = session.fromPartition('config-test');
  try {
    await useProxy(ses, parseProxy(proxy));
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const res = await request(normalizeBaseUrl(baseUrl), token, 'GET', '/todos', undefined, AbortSignal.timeout(3500), (input, init) => sessionFetch(ses, input, init));
  return res.error ? { ok: false, error: res.error } : { ok: true };
});

// A failure to connect after saving is reported as a warning, not an error.
async function saveAndApplyConfig(rawConfig) {
  let normalized;
  try {
    normalized = withDefaults(rawConfig);
    for (const ws of normalized.workspaces) {
      parseProxy(ws.proxy); // refuse a malformed proxy before it reaches the file
    }
    writeConfigFile(serializeConfig(normalized, DEFAULT_CONFIG));
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const warning = await applyConfig(normalized).then(() => null, (err) => err.message);
  return {
    ok: true,
    warning,
    config: normalized,
    workspace: getActiveWorkspace(normalized, DEFAULT_CONFIG),
  };
}

ipcMain.handle('config:save', (_event, newConfig) => saveAndApplyConfig(newConfig));

ipcMain.handle('workspace:switch', (_event, workspaceId) => {
  try {
    const raw = readConfigFile() || currentConfig;
    return saveAndApplyConfig(setActiveWorkspace(raw, workspaceId, DEFAULT_CONFIG));
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

function resolveInitialBounds(saved) {
  const fallback = { width: 580, height: 740 };
  if (!saved || typeof saved !== 'object') return fallback;
  const width = Number.isFinite(saved.width) && saved.width >= 320 ? Math.round(saved.width) : fallback.width;
  const height = Number.isFinite(saved.height) && saved.height >= 360 ? Math.round(saved.height) : fallback.height;
  const bounds = { width, height };
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const cx = saved.x + Math.round(width / 2);
    const cy = saved.y + Math.round(height / 2);
    const onScreen = screen.getAllDisplays().some(({ workArea }) => (
      cx >= workArea.x &&
      cx <= workArea.x + workArea.width &&
      cy >= workArea.y &&
      cy <= workArea.y + workArea.height
    ));
    if (onScreen) {
      bounds.x = Math.round(saved.x);
      bounds.y = Math.round(saved.y);
    }
  }
  return bounds;
}

function createWindow() {
  const uiState = getWorkspaceUiState(activeWorkspaceId());
  const initialBounds = resolveInitialBounds(uiState.windowBounds);
  const omarchyTheme = readOmarchyTheme();
  const initialBg = (currentConfig?.theme === 'omarchy-auto' && omarchyTheme?.palette?.['--bg']) || '#1a1b26';

  const win = new BrowserWindow({
    ...initialBounds,
    minWidth: 320,
    minHeight: 360,
    alwaysOnTop: Boolean(uiState.alwaysOnTop),
    title: 'Todo',
    backgroundColor: initialBg,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  win.setMenu(null);

  let boundsTimer = null;
  const persistBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!win.isDestroyed()) {
        writeUiState({ windowBounds: win.getNormalBounds() });
      }
    }, 250);
  };
  win.on('resize', persistBounds);
  win.on('move', persistBounds);
  win.on('close', () => {
    clearTimeout(boundsTimer);
    if (!win.isDestroyed()) {
      writeUiState({ windowBounds: win.getNormalBounds() });
    }
  });

  const openExternalIfHttp = (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        shell.openExternal(rawUrl);
      }
    } catch {}
  };

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfHttp(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    const currentUrl = win.webContents.getURL();
    if (url !== currentUrl) {
      event.preventDefault();
      openExternalIfHttp(url);
    }
  });

  win.loadFile(path.join(__dirname, 'index.html'));
  return win;
}

app.setName('shalimer');

app.whenReady().then(async () => {
  const cfg = readConfigFile();
  if (cfg) {
    try {
      await applyConfig(withDefaults(cfg));
    } catch (err) {
      console.error('Failed to initialize backend on startup:', err);
    }
  }
  createWindow();
  startOmarchyThemeWatcher();
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  omarchyThemeWatcher?.close();
  omarchyThemeWatcher = null;
  stopEvents();
  stopBackend();
});
