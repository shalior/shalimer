// Pure workspace configuration helpers shared between Electron and Android clients.

export function normalizeWorkspace(raw, index = 0, defaults = {}) {
  const rawId = typeof raw?.id === 'string' ? raw.id.trim() : '';
  const rawName = typeof raw?.name === 'string' ? raw.name.trim() : '';
  const baseUrl = String(raw?.baseUrl ?? defaults.baseUrl ?? '').trim();
  const token = String(raw?.token ?? defaults.token ?? '').trim();
  const autoSpawn = Boolean(raw?.autoSpawn ?? defaults.autoSpawn ?? false);
  const proxy = String(raw?.proxy ?? defaults.proxy ?? '').trim();

  return {
    id: rawId || (index === 0 ? 'default' : `ws_${index + 1}`),
    name: rawName || (index === 0 ? 'Default' : `Workspace ${index + 1}`),
    baseUrl,
    token,
    autoSpawn,
    proxy,
  };
}

export function normalizeConfig(raw, defaults = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  let rawWorkspaces;
  if (Array.isArray(source.workspaces) && source.workspaces.length > 0) {
    rawWorkspaces = source.workspaces;
  } else {
    rawWorkspaces = [
      {
        id: 'default',
        name: 'Default',
        baseUrl: source.baseUrl ?? defaults.baseUrl ?? '',
        token: source.token ?? defaults.token ?? '',
        autoSpawn: source.autoSpawn ?? defaults.autoSpawn ?? false,
        proxy: source.proxy ?? defaults.proxy ?? '',
      },
    ];
  }

  const seenIds = new Set();
  const workspaces = rawWorkspaces.map((ws, idx) => {
    const normalized = normalizeWorkspace(ws, idx, defaults);
    let id = normalized.id;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${normalized.id}_${suffix++}`;
    }
    seenIds.add(id);
    return id === normalized.id ? normalized : { ...normalized, id };
  });

  const requestedId = typeof source.activeWorkspaceId === 'string' ? source.activeWorkspaceId.trim() : '';
  const active = workspaces.find((ws) => ws.id === requestedId) || workspaces[0];

  return {
    ...defaults,
    ...source,
    activeWorkspaceId: active.id,
    workspaces,
    baseUrl: active.baseUrl,
    token: active.token,
    autoSpawn: active.autoSpawn,
    proxy: active.proxy,
    ai: { ...(defaults.ai || {}), ...(source.ai || {}) },
  };
}

export function serializeConfig(raw, defaults = {}) {
  const cfg = normalizeConfig(raw, defaults);
  const out = {
    activeWorkspaceId: cfg.activeWorkspaceId,
    workspaces: cfg.workspaces.map((ws) => ({
      id: ws.id,
      name: ws.name,
      baseUrl: ws.baseUrl,
      token: ws.token,
      autoSpawn: Boolean(ws.autoSpawn),
      proxy: ws.proxy || '',
    })),
    hideDone: Boolean(cfg.hideDone),
    theme: cfg.theme,
    density: cfg.density,
    ai: cfg.ai,
  };
  if (out.theme === undefined) delete out.theme;
  if (out.density === undefined) delete out.density;
  return out;
}

export function getActiveWorkspace(raw, defaults = {}) {
  const cfg = normalizeConfig(raw, defaults);
  return cfg.workspaces.find((ws) => ws.id === cfg.activeWorkspaceId) || cfg.workspaces[0];
}

export function setActiveWorkspace(raw, workspaceId, defaults = {}) {
  const cfg = normalizeConfig(raw, defaults);
  const target = cfg.workspaces.find((ws) => ws.id === workspaceId);
  if (!target) {
    throw new Error(`Workspace "${workspaceId}" not found.`);
  }
  return normalizeConfig({ ...cfg, activeWorkspaceId: target.id }, defaults);
}

export function upsertWorkspace(raw, workspace, defaults = {}, { activate = false } = {}) {
  const cfg = normalizeConfig(raw, defaults);
  const idx = cfg.workspaces.findIndex((ws) => ws.id === workspace?.id);
  const normalized = normalizeWorkspace(workspace, idx >= 0 ? idx : cfg.workspaces.length, defaults);
  const workspaces =
    idx >= 0
      ? cfg.workspaces.map((ws, i) => (i === idx ? normalized : ws))
      : [...cfg.workspaces, normalized];
  return normalizeConfig(
    {
      ...cfg,
      workspaces,
      activeWorkspaceId: activate ? normalized.id : cfg.activeWorkspaceId,
    },
    defaults
  );
}

export function removeWorkspace(raw, workspaceId, defaults = {}) {
  const cfg = normalizeConfig(raw, defaults);
  if (cfg.workspaces.length <= 1) {
    throw new Error('Cannot delete the last remaining workspace.');
  }
  const nextWorkspaces = cfg.workspaces.filter((ws) => ws.id !== workspaceId);
  if (nextWorkspaces.length === cfg.workspaces.length) {
    throw new Error(`Workspace "${workspaceId}" not found.`);
  }
  const activeWorkspaceId =
    cfg.activeWorkspaceId === workspaceId ? nextWorkspaces[0].id : cfg.activeWorkspaceId;
  return normalizeConfig({ ...cfg, workspaces: nextWorkspaces, activeWorkspaceId }, defaults);
}

export function nextWorkspaceId(workspaces = []) {
  const existing = new Set(workspaces.map((ws) => ws.id));
  let idx = workspaces.length + 1;
  while (existing.has(`ws_${idx}`)) idx++;
  return `ws_${idx}`;
}

export const WORKSPACE_UI_KEYS = [
  'selectedTagId',
  'collapsedTodoIds',
  'doneSectionCollapsed',
  'hideDone',
];

export function extractWorkspaceUiState(raw, workspaceId, defaults = {}, workspaceKeys = WORKSPACE_UI_KEYS) {
  if (!raw || typeof raw !== 'object') return { ...defaults };
  const keySet = new Set(workspaceKeys);
  const wsMap = raw.workspaces && typeof raw.workspaces === 'object' ? raw.workspaces : null;
  const globalFields = {};
  const legacyFields = {};

  for (const [k, v] of Object.entries(raw)) {
    if (k === 'workspaces') continue;
    if (keySet.has(k)) {
      if (v !== undefined) legacyFields[k] = v;
    } else {
      globalFields[k] = v;
    }
  }

  if (wsMap && wsMap[workspaceId]) {
    return { ...defaults, ...globalFields, ...wsMap[workspaceId] };
  }
  // Migrate legacy flat UI state only if no workspace buckets exist yet.
  if (!wsMap || Object.keys(wsMap).length === 0) {
    return { ...defaults, ...globalFields, ...legacyFields };
  }
  return { ...defaults, ...globalFields };
}

export function mergeWorkspaceUiState(raw, patch, workspaceId, workspaceKeys = WORKSPACE_UI_KEYS) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const keySet = new Set(workspaceKeys);
  const nextRaw = { ...source };
  const wsPatch = {};
  let hasWsPatch = false;

  for (const [k, v] of Object.entries(patch || {})) {
    if (keySet.has(k)) {
      wsPatch[k] = v;
      hasWsPatch = true;
    } else {
      nextRaw[k] = v;
    }
  }

  if (hasWsPatch) {
    const existingMap =
      source.workspaces && typeof source.workspaces === 'object' ? source.workspaces : {};
    let baseBucket = existingMap[workspaceId];
    // Preserve legacy top-level keys into the initial bucket on first scoped write.
    if (!baseBucket && Object.keys(existingMap).length === 0) {
      baseBucket = {};
      for (const k of keySet) {
        if (source[k] !== undefined) baseBucket[k] = source[k];
        delete nextRaw[k];
      }
    }
    nextRaw.workspaces = {
      ...existingMap,
      [workspaceId]: { ...(baseBucket || {}), ...wsPatch },
    };
  }

  return nextRaw;
}
