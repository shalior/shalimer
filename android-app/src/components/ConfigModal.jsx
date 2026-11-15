import React, { useState, useEffect } from 'react';
import { useTodo } from '../context/TodoContext';
import { loadConfig } from '../services/storage';
import { normalizeConfig, nextWorkspaceId } from '../context/workspaceConfig';
import { X, Check, Server, Sparkles, AlertCircle, RefreshCw, Plus, Trash2 } from 'lucide-react';

export function ConfigModal() {
  const { configModal, closeConfigModal, applyNewConfig, testConnection, configState } = useTodo();

  const [workspacesLocal, setWorkspacesLocal] = useState([]);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState('default');
  const [aiUrl, setAiUrl] = useState('https://api.openai.com/v1');
  const [aiKey, setAiKey] = useState('');
  const [aiModel, setAiModel] = useState('gpt-4o-mini');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null); // { ok: boolean, error?: string }
  const [saving, setSaving] = useState(false);

  const editingWorkspace =
    workspacesLocal.find((ws) => ws.id === editingWorkspaceId) ||
    workspacesLocal[0] || {
      id: 'default',
      name: 'Default',
      baseUrl: '',
      token: '',
    };

  const updateEditingWorkspace = (patch) => {
    setWorkspacesLocal((prev) =>
      prev.map((ws) => (ws.id === editingWorkspace.id ? { ...ws, ...patch } : ws))
    );
  };

  useEffect(() => {
    if (configModal.open) {
      (async () => {
        const { config } = await loadConfig();
        const norm = normalizeConfig(config);
        setWorkspacesLocal(norm.workspaces);
        setEditingWorkspaceId(norm.activeWorkspaceId);
        setAiUrl(norm.ai?.url || 'https://api.openai.com/v1');
        setAiKey(norm.ai?.key || '');
        setAiModel(norm.ai?.model || 'gpt-4o-mini');
        setTestResult(null);
      })();
    }
  }, [configModal.open]);

  if (!configModal.open) return null;

  const baseUrl = editingWorkspace.baseUrl || '';
  const token = editingWorkspace.token || '';

  const handleAddWorkspace = () => {
    const id = nextWorkspaceId(workspacesLocal);
    const created = {
      id,
      name: `Workspace ${workspacesLocal.length + 1}`,
      baseUrl: 'http://10.0.2.2:8000',
      token: '',
    };
    setWorkspacesLocal((prev) => [...prev, created]);
    setEditingWorkspaceId(id);
    setTestResult(null);
  };

  const handleDeleteWorkspace = () => {
    if (workspacesLocal.length <= 1) return;
    const remaining = workspacesLocal.filter((ws) => ws.id !== editingWorkspace.id);
    setWorkspacesLocal(remaining);
    setEditingWorkspaceId(remaining[0].id);
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testConnection({ baseUrl, token });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err.message });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const newConfig = normalizeConfig({
        activeWorkspaceId: editingWorkspace.id,
        workspaces: workspacesLocal,
        ai: {
          url: aiUrl.trim(),
          key: aiKey.trim(),
          model: aiModel.trim() || 'gpt-4o-mini',
        },
      });
      await applyNewConfig(newConfig);
      closeConfigModal();
    } catch (err) {
      setTestResult({ ok: false, error: `Failed to save: ${err.message}` });
    } finally {
      setSaving(false);
    }
  };

  const isInitialSetup = !configState?.exists || !configState?.config?.baseUrl;

  return (
    <div
      onClick={isInitialSetup ? undefined : closeConfigModal}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-surface border border-selected/80 rounded-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-selected/40 bg-surface/50">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold text-fg font-mono uppercase tracking-wider">
              Server & AI Settings
            </h2>
          </div>
          {!isInitialSetup && (
            <button
              type="button"
              onClick={closeConfigModal}
              className="p-1 rounded-lg text-muted hover:text-fg hover:bg-selected/40 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-5">
          {configModal.notice && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-accent/10 border border-accent/30 text-accent text-xs font-mono">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{configModal.notice}</span>
            </div>
          )}

          {/* Remote Backend Settings */}
          <div className="space-y-3">
            <div className="text-xs font-mono font-bold text-accent uppercase tracking-wider">
              Workspace &amp; Remote Server
            </div>

            {!isInitialSetup && (
              <div className="space-y-2 pb-2 border-b border-selected/30">
                <label className="block text-[11px] font-mono text-muted">
                  Active / Edited Workspace
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={editingWorkspace.id}
                    onChange={(e) => {
                      setEditingWorkspaceId(e.target.value);
                      setTestResult(null);
                    }}
                    className="flex-1 min-w-0 min-h-11 bg-selected/30 text-fg text-xs font-mono px-3 rounded-xl border border-selected/70 focus:border-accent outline-none"
                  >
                    {workspacesLocal.map((ws, idx) => (
                      <option key={ws.id} value={ws.id}>
                        {idx < 9 ? `[${idx + 1}] ` : ''}{ws.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddWorkspace}
                    aria-label="Add workspace"
                    className="min-h-11 px-3 rounded-xl bg-accent/15 text-accent border border-accent/40 text-xs font-mono font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New</span>
                  </button>
                  <button
                    type="button"
                    disabled={workspacesLocal.length <= 1}
                    onClick={handleDeleteWorkspace}
                    aria-label="Delete workspace"
                    className="min-h-11 px-3 rounded-xl bg-error/10 text-error border border-error/30 text-xs font-mono disabled:opacity-35 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-mono text-muted mb-1">
                Workspace Name
              </label>
              <input
                type="text"
                required
                placeholder="Personal, Work…"
                value={editingWorkspace.name}
                onChange={(e) => updateEditingWorkspace({ name: e.target.value })}
                className="w-full bg-selected/30 text-fg text-xs font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted mb-1">
                Backend Server URL
              </label>
              <input
                type="url"
                required
                placeholder="http://192.168.1.100:8000"
                value={baseUrl}
                onChange={(e) => updateEditingWorkspace({ baseUrl: e.target.value })}
                className="w-full bg-selected/30 text-fg text-xs font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
              />
              <span className="text-[10px] text-muted/70 font-mono mt-1 block">
                The HTTP/HTTPS address where your Shalimer backend is running.
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted mb-1">
                Access Token (Bearer Auth)
              </label>
              <input
                type="password"
                placeholder="Leave blank if backend runs without auth"
                value={token}
                onChange={(e) => updateEditingWorkspace({ token: e.target.value })}
                className="w-full bg-selected/30 text-fg text-xs font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
              />
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || !baseUrl}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-selected/50 hover:bg-selected text-fg text-xs font-mono font-medium disabled:opacity-40 cursor-pointer"
              >
                {testing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
                <span>Test Connection</span>
              </button>

              {testResult && (
                <div
                  className={`text-xs font-mono flex items-center gap-1.5 ${
                    testResult.ok ? 'text-success' : 'text-error'
                  }`}
                >
                  {testResult.ok ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Connected successfully!</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[200px]">{testResult.error || 'Connection failed'}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* AI Settings Section */}
          <div className="border-t border-selected/40 pt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-purple-300 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Configuration (OpenAI Compatible)</span>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted mb-1">
                AI API URL
              </label>
              <input
                type="url"
                placeholder="https://api.openai.com/v1"
                value={aiUrl}
                onChange={(e) => setAiUrl(e.target.value)}
                className="w-full bg-selected/30 text-fg text-xs font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted mb-1">
                AI API Key
              </label>
              <input
                type="password"
                placeholder="sk-..."
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
                className="w-full bg-selected/30 text-fg text-xs font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted mb-1">
                Model Name
              </label>
              <input
                type="text"
                placeholder="gpt-4o-mini"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                className="w-full bg-selected/30 text-fg text-xs font-mono px-3.5 py-2.5 rounded-xl border border-selected/70 focus:border-accent outline-none"
              />
            </div>
          </div>

          {/* Footer Submit */}
          <div className="border-t border-selected/40 pt-4 flex items-center justify-end gap-2">
            {!isInitialSetup && (
              <button
                type="button"
                onClick={closeConfigModal}
                className="px-4 py-2 rounded-xl text-xs font-mono text-muted hover:text-fg cursor-pointer"
              >
                Cancel
              </button>
            )}

            <button
              type="submit"
              disabled={saving || !baseUrl}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent text-[#1a1b26] font-semibold text-xs font-mono shadow-md disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving…' : 'Save & Connect'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
