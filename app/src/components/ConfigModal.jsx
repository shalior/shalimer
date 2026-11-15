import React, { useState, useEffect, useRef } from 'react';
import { useTodo } from '../context/TodoContext';
import { THEME_PRESETS } from '../utils/themes';
import { normalizeConfig, nextWorkspaceId } from '../context/workspaceConfig';

export function ConfigModal() {
  const {
    configModal,
    closeConfigModal,
    theme,
    density,
    say,
    load,
    showError,
    appVersion,
    applySavedConfig,
  } = useTodo();
  const { open, isInitialSetup, configInfo, notice } = configModal;

  const [configPath, setConfigPath] = useState('');
  const [workspacesLocal, setWorkspacesLocal] = useState([]);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState('default');
  const [hideDoneLocal, setHideDoneLocal] = useState(false);
  const [themeLocal, setThemeLocal] = useState(theme || 'tokyo-night');
  const [densityLocal, setDensityLocal] = useState(density || 'comfortable');
  const [aiUrl, setAiUrl] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [aiKey, setAiKey] = useState('');

  const [statusMsg, setStatusMsg] = useState({ text: '', type: 'info' });
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const nameInputRef = useRef(null);
  const baseUrlInputRef = useRef(null);
  const tokenInputRef = useRef(null);

  const editingWorkspace =
    workspacesLocal.find((ws) => ws.id === editingWorkspaceId) ||
    workspacesLocal[0] || {
      id: 'default',
      name: 'Default',
      baseUrl: '',
      token: '',
      autoSpawn: false,
      proxy: '',
    };

  const updateEditingWorkspace = (patch) => {
    setWorkspacesLocal((prev) =>
      prev.map((ws) => (ws.id === editingWorkspace.id ? { ...ws, ...patch } : ws))
    );
  };

  useEffect(() => {
    if (!open) return;

    let mounted = true;
    async function fetchConfig() {
      try {
        const info = configInfo || (await window.api.getConfig());
        if (!mounted) return;
        setConfigPath(info.path || '');
        const cfg = normalizeConfig(info.config || {});
        setWorkspacesLocal(cfg.workspaces);
        setEditingWorkspaceId(cfg.activeWorkspaceId);
        setHideDoneLocal(Boolean(cfg.hideDone));
        setThemeLocal(cfg.theme || theme || 'tokyo-night');
        setDensityLocal(cfg.density || density || 'comfortable');
        setAiUrl(cfg.ai?.url || '');
        setAiModel(cfg.ai?.model || '');
        setAiKey(cfg.ai?.key || '');

        if (notice) {
          setStatusMsg({ text: notice, type: 'error' });
          setTimeout(() => tokenInputRef.current?.focus(), 50);
        } else {
          setStatusMsg({ text: '', type: 'info' });
          setTimeout(() => baseUrlInputRef.current?.focus(), 50);
        }
      } catch (err) {
        if (mounted) {
          setStatusMsg({ text: `Failed to load config: ${err.message}`, type: 'error' });
        }
      }
    }

    fetchConfig();
    return () => {
      mounted = false;
    };
  }, [open, configInfo, notice]);

  if (!open) return null;

  const baseUrl = editingWorkspace.baseUrl || '';
  const token = editingWorkspace.token || '';
  const autoSpawn = Boolean(editingWorkspace.autoSpawn);
  const proxy = editingWorkspace.proxy || '';
  const tokenRequired = !autoSpawn;

  const handleAddWorkspace = () => {
    const id = nextWorkspaceId(workspacesLocal);
    const num = workspacesLocal.length + 1;
    const created = {
      id,
      name: `Workspace ${num}`,
      baseUrl: 'http://127.0.0.1:8000',
      token: '',
      autoSpawn: false,
      proxy: '',
    };
    setWorkspacesLocal((prev) => [...prev, created]);
    setEditingWorkspaceId(id);
    setStatusMsg({ text: '', type: 'info' });
    setTimeout(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }, 20);
  };

  const handleDeleteWorkspace = () => {
    if (workspacesLocal.length <= 1) return;
    const remaining = workspacesLocal.filter((ws) => ws.id !== editingWorkspace.id);
    setWorkspacesLocal(remaining);
    setEditingWorkspaceId(remaining[0].id);
    setStatusMsg({ text: '', type: 'info' });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setStatusMsg({ text: `Testing connection to ${baseUrl}…`, type: 'info' });

    try {
      const result = await window.api.testConnection({
        baseUrl: baseUrl.trim(),
        token: token.trim(),
        proxy: proxy.trim(),
      });
      if (result.ok) {
        setStatusMsg({
          text: `✓ Connected successfully to backend at ${baseUrl}`,
          type: 'success',
        });
      } else {
        setStatusMsg({
          text: `✗ Could not reach backend: ${result.error}`,
          type: 'error',
        });
      }
    } catch (err) {
      setStatusMsg({ text: `✗ Test failed: ${err.message}`, type: 'error' });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const ai = {};
    if (aiUrl.trim()) ai.url = aiUrl.trim();
    if (aiModel.trim()) ai.model = aiModel.trim();
    ai.key = aiKey.trim();

    const newConfig = normalizeConfig({
      activeWorkspaceId: editingWorkspace.id,
      workspaces: workspacesLocal,
      hideDone: hideDoneLocal,
      theme: themeLocal,
      density: densityLocal,
      ai,
    });

    setSaving(true);
    setStatusMsg({ text: 'Saving configuration and connecting…', type: 'info' });

    try {
      const res = await applySavedConfig(newConfig);
      if (!res?.ok) {
        setStatusMsg({ text: `✗ Failed to save: ${res?.error || 'Unknown error'}`, type: 'error' });
        return;
      }

      closeConfigModal();
      say(res.warning || 'Configuration saved.', Boolean(res.warning));
      await load().catch(showError);
    } catch (err) {
      setStatusMsg({ text: `✗ Error: ${err.message}`, type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      id="config-modal"
      className="fixed inset-0 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
    >
      <div className="config-dialog bg-bg border border-muted/60 rounded-lg w-full max-w-[540px] p-6 shadow-2xl max-h-[90vh] overflow-y-auto font-mono">
        <div className="config-dialog-header flex items-baseline justify-between gap-3 mb-1.5">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 id="config-title" className="m-0 text-base font-semibold text-accent">
              {isInitialSetup ? 'Welcome to Shalimer' : 'Settings'}
            </h2>
            {appVersion && (
              <span
                id="config-version"
                className="text-[11px] text-muted tabular-nums select-text"
                title={`Shalimer version ${appVersion}`}
              >
                v{appVersion}
              </span>
            )}
          </div>
          <div
            id="config-path"
            className="config-path-badge text-[11px] text-muted bg-selected/50 px-2 py-0.5 rounded break-all max-w-[300px]"
            title={configPath}
          >
            {configPath}
          </div>
        </div>
        <p id="config-desc" className="config-desc m-0 mb-4 text-xs text-muted leading-relaxed">
          {isInitialSetup
            ? 'No configuration file was found. Please specify your backend URL and client preferences to get started.'
            : 'Configure the backend connection and client preferences.'}
        </p>

        <form id="config-form" onSubmit={handleSubmit} className="space-y-3.5">
          <fieldset className="border border-selected/80 rounded-md p-3.5 space-y-2.5">
            <legend className="text-accent text-xs font-semibold px-1 uppercase tracking-wider">
              Workspace &amp; Backend
            </legend>

            {!isInitialSetup && (
              <div className="form-row pb-1 border-b border-selected/40">
                <label htmlFor="cfg-workspace-select" className="block text-xs text-fg mb-1 font-medium">
                  Active / Edited Workspace
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="cfg-workspace-select"
                    value={editingWorkspace.id}
                    onChange={(e) => {
                      setEditingWorkspaceId(e.target.value);
                      setStatusMsg({ text: '', type: 'info' });
                    }}
                    className="flex-1 min-w-0 px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
                  >
                    {workspacesLocal.map((ws, idx) => (
                      <option key={ws.id} value={ws.id}>
                        {idx < 9 ? `[${idx + 1}] ` : ''}{ws.name} ({ws.baseUrl || 'unconfigured'})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    id="btn-add-workspace"
                    onClick={handleAddWorkspace}
                    className="px-2.5 py-1.5 rounded border border-accent/50 text-accent hover:bg-accent/15 text-xs font-medium cursor-pointer shrink-0 transition-colors"
                  >
                    + New
                  </button>
                  <button
                    type="button"
                    id="btn-delete-workspace"
                    disabled={workspacesLocal.length <= 1}
                    onClick={handleDeleteWorkspace}
                    title={workspacesLocal.length <= 1 ? 'At least one workspace is required' : 'Delete this workspace'}
                    className="px-2.5 py-1.5 rounded border border-error/40 text-error hover:bg-error/15 text-xs font-medium cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}

            <div className="form-row">
              <label htmlFor="cfg-workspace-name" className="block text-xs text-fg mb-1 font-medium">
                Workspace Name
              </label>
              <input
                type="text"
                id="cfg-workspace-name"
                ref={nameInputRef}
                placeholder="Personal, Work, Local…"
                required
                value={editingWorkspace.name}
                onChange={(e) => updateEditingWorkspace({ name: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
            </div>

            <div className="form-row">
              <label htmlFor="cfg-base-url" className="block text-xs text-fg mb-1 font-medium">
                Base URL
              </label>
              <input
                type="url"
                id="cfg-base-url"
                ref={baseUrlInputRef}
                placeholder="http://127.0.0.1:8000"
                required
                value={baseUrl}
                onChange={(e) => updateEditingWorkspace({ baseUrl: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
              <span className="field-hint block text-[11px] text-muted mt-1 leading-normal">
                The HTTP address where shalimer-backend is running.
              </span>
            </div>

            <div className="form-row">
              <label htmlFor="cfg-token" className="block text-xs text-fg mb-1 font-medium">
                Access token
              </label>
              <input
                type="password"
                id="cfg-token"
                ref={tokenInputRef}
                placeholder="Token from the backend's APP_TOKENS"
                autoComplete="off"
                required={tokenRequired}
                value={token}
                onChange={(e) => updateEditingWorkspace({ token: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
              <span className="field-hint block text-[11px] text-muted mt-1 leading-normal">
                Sent as a bearer token on every request. Ask the backend's operator for
                one. Optional with auto-start, which generates its own.
              </span>
            </div>

            <div className="form-row-checkbox mt-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs text-fg select-none">
                <input
                  type="checkbox"
                  id="cfg-auto-spawn"
                  checked={autoSpawn}
                  onChange={(e) => updateEditingWorkspace({ autoSpawn: e.target.checked })}
                  className="accent-accent w-4 h-4 cursor-pointer rounded"
                />
                <span>Auto-start local backend process</span>
              </label>
              <span className="field-hint block text-[11px] text-muted mt-1 leading-normal pl-6">
                Spawns the local backend binary automatically on startup.
              </span>
            </div>
          </fieldset>

          <fieldset className="border border-selected/80 rounded-md p-3.5">
            <legend className="text-accent text-xs font-semibold px-1 uppercase tracking-wider">
              Proxy (optional, per workspace)
            </legend>
            <div className="form-row">
              <label htmlFor="cfg-proxy" className="block text-xs text-fg mb-1 font-medium">
                Proxy URL
              </label>
              <input
                type="text"
                id="cfg-proxy"
                placeholder="socks5://127.0.0.1:1080"
                autoComplete="off"
                spellCheck={false}
                value={proxy}
                onChange={(e) => updateEditingWorkspace({ proxy: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
              <span className="field-hint block text-[11px] text-muted mt-1 leading-normal">
                Backend and AI requests go through this proxy. Use socks5://host:port or
                http://host:port, without a username or password. Loopback addresses such as
                127.0.0.1 always connect directly. Leave empty to connect directly.
              </span>
            </div>
          </fieldset>

          <fieldset className="border border-selected/80 rounded-md p-3.5 space-y-3">
            <legend className="text-accent text-xs font-semibold px-1 uppercase tracking-wider">
              Client Preferences
            </legend>
            <div className="form-row-checkbox">
              <label className="flex items-center gap-2 cursor-pointer text-xs text-fg select-none">
                <input
                  type="checkbox"
                  id="cfg-hide-done"
                  checked={hideDoneLocal}
                  onChange={(e) => setHideDoneLocal(e.target.checked)}
                  className="accent-accent w-4 h-4 cursor-pointer rounded"
                />
                <span>Hide completed tasks on startup</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="form-row">
                <label htmlFor="cfg-theme" className="block text-xs text-fg mb-1 font-medium">
                  Theme
                </label>
                <select
                  id="cfg-theme"
                  value={themeLocal}
                  onChange={(e) => setThemeLocal(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
                >
                  {THEME_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-row">
                <label htmlFor="cfg-density" className="block text-xs text-fg mb-1 font-medium">
                  List density
                </label>
                <select
                  id="cfg-density"
                  value={densityLocal}
                  onChange={(e) => setDensityLocal(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
                >
                  <option value="comfortable">Comfortable</option>
                  <option value="compact">Compact</option>
                </select>
              </div>
            </div>
          </fieldset>

          <fieldset className="border border-selected/80 rounded-md p-3.5 space-y-2.5">
            <legend className="text-accent text-xs font-semibold px-1 uppercase tracking-wider">
              AI Assistance (optional)
            </legend>
            <div className="form-row">
              <label htmlFor="cfg-ai-url" className="block text-xs text-fg mb-1 font-medium">
                Provider URL
              </label>
              <input
                type="url"
                id="cfg-ai-url"
                placeholder="https://api.openai.com/v1"
                value={aiUrl}
                onChange={(e) => setAiUrl(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
            </div>
            <div className="form-row">
              <label htmlFor="cfg-ai-model" className="block text-xs text-fg mb-1 font-medium">
                Model
              </label>
              <input
                type="text"
                id="cfg-ai-model"
                placeholder="gpt-4o-mini"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
            </div>
            <div className="form-row">
              <label htmlFor="cfg-ai-key" className="block text-xs text-fg mb-1 font-medium">
                API Key
              </label>
              <input
                type="password"
                id="cfg-ai-key"
                placeholder="sk-..."
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface border border-selected rounded text-fg text-xs focus:border-accent focus:outline-none transition-colors"
              />
            </div>
          </fieldset>

          {statusMsg.text && (
            <div
              id="config-status"
              className={`config-status p-2.5 rounded text-xs mb-3.5 leading-relaxed break-words border ${
                statusMsg.type === 'error'
                  ? 'error bg-error/15 border-error text-error'
                  : statusMsg.type === 'success'
                  ? 'success bg-success/15 border-success text-success'
                  : 'info bg-accent/15 border-accent text-accent'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="config-actions flex justify-between items-center gap-3 mt-5 pt-3 border-t border-selected/40">
            <button
              type="button"
              id="btn-test-connection"
              className="btn secondary text-xs px-3.5 py-1.5 rounded cursor-pointer border border-muted text-fg hover:border-accent hover:text-accent transition-all duration-150 font-medium select-none disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 bg-transparent"
              disabled={testing || saving}
              onClick={handleTestConnection}
            >
              Test Connection
            </button>
            <div className="config-actions-right flex gap-2">
              {!isInitialSetup && (
                <button
                  type="button"
                  id="btn-cancel-config"
                  className="btn secondary text-xs px-3.5 py-1.5 rounded cursor-pointer border border-muted text-fg hover:border-accent hover:text-accent transition-all duration-150 font-medium select-none disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 bg-transparent"
                  disabled={saving}
                  onClick={closeConfigModal}
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                id="btn-save-config"
                className="btn primary text-xs px-3.5 py-1.5 rounded cursor-pointer border border-transparent bg-accent text-bg font-semibold hover:brightness-110 transition-all duration-150 select-none disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
                disabled={testing || saving}
              >
                Save & Connect
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
