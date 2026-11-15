import { Preferences } from '@capacitor/preferences';
import {
  normalizeConfig,
  serializeConfig,
  extractWorkspaceUiState,
  mergeWorkspaceUiState,
} from '../context/workspaceConfig';

const CONFIG_KEY = 'shalimer_config';
const UI_STATE_KEY = 'shalimer_ui_state';

export const DEFAULT_CONFIG = {
  baseUrl: 'http://10.0.2.2:8000', // Default Android emulator loopback or LAN IP
  token: '',
  ai: {
    url: 'https://api.openai.com/v1',
    key: '',
    model: 'gpt-4o-mini',
  },
};

const DEFAULT_UI_STATE = {
  hideDone: false,
  doneSectionCollapsed: false,
  doneSortOrder: 'recent',
  selectedTagId: 'all',
  collapsedTodoIds: [],
};

async function readJson(key, defaultValue = null) {
  try {
    const { value } = await Preferences.get({ key });
    if (value) return JSON.parse(value);
  } catch {}

  try {
    const local = localStorage.getItem(key);
    if (local) return JSON.parse(local);
  } catch {}

  return defaultValue;
}

async function writeJson(key, value) {
  const json = JSON.stringify(value);
  try {
    await Preferences.set({ key, value: json });
  } catch {}
  try {
    localStorage.setItem(key, json);
  } catch {}
}

function withDefaults(cfg) {
  return normalizeConfig(cfg, DEFAULT_CONFIG);
}

/**
 * Loads configuration from Capacitor Preferences or localStorage.
 */
export async function loadConfig() {
  const raw = await readJson(CONFIG_KEY, null);
  return {
    exists: raw !== null,
    config: withDefaults(raw),
  };
}

/**
 * Saves configuration persistently.
 */
export async function saveConfig(config) {
  const normalized = withDefaults(config);
  await writeJson(CONFIG_KEY, serializeConfig(normalized, DEFAULT_CONFIG));
  return normalized;
}

/**
 * Loads UI preferences (hideDone, collapsed items, etc.) scoped to a workspace.
 */
export async function loadUiState(workspaceId = 'default') {
  const raw = await readJson(UI_STATE_KEY, null);
  return extractWorkspaceUiState(raw, workspaceId, DEFAULT_UI_STATE);
}

/**
 * Saves UI preferences scoped to a workspace.
 */
export async function saveUiState(state, workspaceId = 'default') {
  const raw = (await readJson(UI_STATE_KEY, null)) || {};
  const nextRaw = mergeWorkspaceUiState(raw, state, workspaceId);
  await writeJson(UI_STATE_KEY, nextRaw);
}
