const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  request: (method, url, body) => ipcRenderer.invoke('api', method, url, body),
  info: () => ipcRenderer.invoke('info'),
  prioritize: (todos) => ipcRenderer.invoke('ai:prioritize', todos),
  fixGrammar: (todo) => ipcRenderer.invoke('ai:fix-grammar', todo),
  breakdown: (todo) => ipcRenderer.invoke('ai:breakdown', todo),
  autoTag: (payload) => ipcRenderer.invoke('ai:auto-tag', payload),
  getOmarchyTheme: () => ipcRenderer.invoke('theme:get'),
  setAlwaysOnTop: (pinned) => ipcRenderer.invoke('window:set-always-on-top', pinned),
  onThemeChanged: (callback) => {
    const handler = (_event, theme) => callback(theme);
    ipcRenderer.on('theme:changed', handler);
    return () => ipcRenderer.removeListener('theme:changed', handler);
  },
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  switchWorkspace: (workspaceId) => ipcRenderer.invoke('workspace:switch', workspaceId),
  testConnection: (params) => ipcRenderer.invoke('config:test', params),
  getAttachments: () => ipcRenderer.invoke('attachments:get-all'),
  pickAttachments: () => ipcRenderer.invoke('attachments:pick'),
  addAttachments: (todoId, filePaths) => ipcRenderer.invoke('attachments:add', todoId, filePaths),
  removeAttachment: (todoId, attachmentId) => ipcRenderer.invoke('attachments:remove', todoId, attachmentId),
  saveAllAttachments: (data) => ipcRenderer.invoke('attachments:save-all', data),
  openAttachment: (filePath) => ipcRenderer.invoke('attachments:open', filePath),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  getUiState: () => ipcRenderer.invoke('uiState:get'),
  saveUiState: (patch) => ipcRenderer.invoke('uiState:save', patch),
  onDataChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('data:changed', handler);
    return () => ipcRenderer.removeListener('data:changed', handler);
  },
  onConnectionStatus: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('connection:status', handler);
    return () => ipcRenderer.removeListener('connection:status', handler);
  },
});

