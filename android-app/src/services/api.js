import { Clipboard } from '@capacitor/clipboard';
import { createAi } from './ai';

function normalizeBaseUrl(url) {
  if (!url) return '';
  return url.trim().replace(/\/+$/, '');
}

function authHeaders(token, headers = {}) {
  return token ? { ...headers, Authorization: `Bearer ${token}` } : headers;
}

export class ApiService {
  constructor(config = {}) {
    this.updateConfig(config);
    this.eventsController = null;
    this.aiInstance = null;
  }

  updateConfig(config) {
    this.baseUrl = normalizeBaseUrl(config?.baseUrl || '');
    this.token = config?.token || '';
    this.aiConfig = config?.ai || null;
    this.aiInstance = null;
  }

  getAi() {
    if (!this.aiInstance && this.aiConfig) {
      this.aiInstance = createAi(this.aiConfig);
    }
    return this.aiInstance;
  }

  async request(method, url, body, signal) {
    if (!this.baseUrl) {
      return { error: 'Remote backend is not configured. Please open Settings.' };
    }

    const headers = authHeaders(this.token, {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });

    try {
      const res = await fetch(`${this.baseUrl}/api${url}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal || AbortSignal.timeout(15_000),
      });

      const text = await res.text();
      const data = text ? JSON.parse(text) : null;

      if (!res.ok) {
        return {
          error: data?.message || `Request failed (${res.status})`,
          status: res.status,
        };
      }
      return { data };
    } catch (err) {
      return { error: `Failed to connect to backend (${this.baseUrl}): ${err.message}` };
    }
  }

  async testConnection({ baseUrl, token }) {
    const normUrl = normalizeBaseUrl(baseUrl);
    if (!normUrl) return { ok: false, error: 'Server URL is required' };

    const headers = authHeaders(token, { Accept: 'application/json' });
    try {
      const res = await fetch(`${normUrl}/api/todos`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(6000),
      });

      if (!res.ok) {
        if (res.status === 401) {
          return { ok: false, error: 'Unauthorized: Access token is missing or invalid.' };
        }
        return { ok: false, error: `Server returned HTTP ${res.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: `Connection failed: ${err.message}` };
    }
  }

  stopEvents() {
    if (this.eventsController) {
      this.eventsController.abort();
      this.eventsController = null;
    }
  }

  startEvents(onDataChanged, onConnectionStatus) {
    this.stopEvents();
    if (!this.baseUrl) return;

    this.eventsController = new AbortController();
    const signal = this.eventsController.signal;

    const runStream = async () => {
      let retryMs = 1000;
      const MAX_RETRY_MS = 25000;

      while (!signal.aborted) {
        try {
          onConnectionStatus?.({ connected: false, reconnecting: true });
          const headers = authHeaders(this.token, { Accept: 'text/event-stream' });
          const res = await fetch(`${this.baseUrl}/api/events`, {
            headers,
            signal,
          });

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }

          onConnectionStatus?.({ connected: true, reconnecting: false });
          retryMs = 1000;
          onDataChanged?.(); // Reload on connect/reconnect

          const reader = res.body?.getReader();
          if (!reader) throw new Error('No readable stream response body');

          const decoder = new TextDecoder();
          let buffer = '';

          while (!signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith('event: change') || trimmed.includes('event: "change"')) {
                onDataChanged?.();
              }
            }
          }
        } catch (err) {
          if (signal.aborted) break;
          onConnectionStatus?.({ connected: false, reconnecting: true, error: err.message });
        }

        // Wait before reconnecting
        await new Promise((r) => setTimeout(r, retryMs));
        retryMs = Math.min(retryMs * 1.5, MAX_RETRY_MS);
      }
    };

    runStream().catch(() => {});
  }

  async writeClipboard(text) {
    try {
      await Clipboard.write({ string: text });
      return true;
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (err) {
        console.warn('Clipboard write failed:', err);
        return false;
      }
    }
  }

  async readClipboard() {
    try {
      const { value } = await Clipboard.read();
      if (value) return value;
    } catch {}
    try {
      return await navigator.clipboard.readText();
    } catch {
      return '';
    }
  }

  async prioritize(todos) {
    const ai = this.getAi();
    if (!ai) throw new Error('AI is not configured. Please open Settings.');
    return await ai.prioritize(todos);
  }

  async fixGrammar(todo) {
    const ai = this.getAi();
    if (!ai) throw new Error('AI is not configured. Please open Settings.');
    return await ai.fixGrammar(todo);
  }

  async breakdown(todo) {
    const ai = this.getAi();
    if (!ai) throw new Error('AI is not configured. Please open Settings.');
    return await ai.breakdown(todo);
  }

  async autoTag(payload) {
    const ai = this.getAi();
    if (!ai) throw new Error('AI is not configured. Please open Settings.');
    return await ai.autoTag(payload);
  }
}
