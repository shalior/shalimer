const fs = require('fs');
const path = require('path');
const os = require('os');

function normalizeHex(raw) {
  if (!raw) return null;
  const s = String(raw).trim().replace(/^0x/i, '#');
  const m = s.match(/^#([0-9a-fA-F]{6})$/);
  return m ? `#${m[1].toLowerCase()}` : null;
}

function mixHex(hexA, hexB, weightB = 0.5) {
  const a = normalizeHex(hexA);
  const b = normalizeHex(hexB);
  if (!a || !b) return a || b || null;
  const parse = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const mix = (c1, c2) => Math.round(c1 * (1 - weightB) + c2 * weightB).toString(16).padStart(2, '0');
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

function isOmarchySystem() {
  if (process.env.OMARCHY_PATH || process.env.OMARCHY_THEME_PATH || process.env.OMARCHY_STATE_DIR) {
    return true;
  }
  const home = os.homedir();
  if (fs.existsSync(path.join(home, '.local', 'state', 'omarchy'))) return true;
  if (fs.existsSync(path.join(home, '.config', 'omarchy'))) return true;
  if (fs.existsSync('/usr/share/omarchy')) return true;
  return false;
}

function getOmarchyDirs(overrideBase = null) {
  if (overrideBase) {
    return {
      currentDir: overrideBase,
      themeDir: path.join(overrideBase, 'theme'),
    };
  }

  const home = os.homedir();
  // Omarchy stores active runtime state in ~/.local/state/omarchy/current/theme
  // per the XDG State Specification ($XDG_STATE_HOME) and Omarchy core theming pipeline.
  const stateDir = path.join(
    process.env.XDG_STATE_HOME || path.join(home, '.local', 'state'),
    'omarchy',
    'current'
  );
  // Optional fallback for legacy or symlinked setups in ~/.config/omarchy/current
  const configDir = path.join(
    process.env.XDG_CONFIG_HOME || path.join(home, '.config'),
    'omarchy',
    'current'
  );

  if (fs.existsSync(path.join(stateDir, 'theme')) || fs.existsSync(stateDir)) {
    return { currentDir: stateDir, themeDir: path.join(stateDir, 'theme') };
  }
  if (fs.existsSync(path.join(configDir, 'theme')) || fs.existsSync(configDir)) {
    return { currentDir: configDir, themeDir: path.join(configDir, 'theme') };
  }

  return { currentDir: stateDir, themeDir: path.join(stateDir, 'theme') };
}

function readOmarchyTheme(dirsOverride = null) {
  if (!dirsOverride && !isOmarchySystem()) return null;
  const { currentDir, themeDir } = dirsOverride || getOmarchyDirs();
  if (!fs.existsSync(themeDir)) return null;

  const raw = {};
  let source = null;
  let themeName = null;
  let isLight = false;

  try {
    const namePath = path.join(currentDir, 'theme.name');
    if (fs.existsSync(namePath)) {
      themeName = fs.readFileSync(namePath, 'utf8').trim();
    }
  } catch {}

  if (fs.existsSync(path.join(themeDir, 'light.mode'))) {
    isLight = true;
  }

  const tryRead = (file) => {
    const p = path.join(themeDir, file);
    if (!fs.existsSync(p)) return null;
    try {
      return fs.readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  };

  const parseThemeLines = (content, regex) => {
    for (const line of content.split(/\r?\n/)) {
      // Remove inline comments (# not followed by a 6-digit hex code)
      const clean = line.replace(/#.*$/, (m) => (/^#[0-9a-fA-F]{6}\b/.test(m) ? m : ''));
      if (/^\s*mode\s*=\s*["']light["']/i.test(line)) {
        isLight = true;
      }
      const m = clean.match(regex);
      if (m) {
        const key = m[1].toLowerCase().replace(/[-.]/g, '_');
        const hex = normalizeHex(m[2]);
        if (hex && !raw[key]) raw[key] = hex;
      }
    }
  };

  const THEME_PARSERS = [
    { names: ['colors.toml', 'alacritty.toml'], regex: /^\s*([a-zA-Z0-9_.-]+)\s*=\s*["']?((?:#|0x)[0-9a-fA-F]{6})["']?/ },
    { names: ['kitty.conf'], regex: /^\s*([a-zA-Z0-9_.-]+)\s+(#[0-9a-fA-F]{6})\b/ },
    { names: ['waybar.css'], regex: /@define-color\s+([a-zA-Z0-9_-]+)\s+(#[0-9a-fA-F]{6})/ },
  ];

  for (const { names, regex } of THEME_PARSERS) {
    for (const name of names) {
      const content = tryRead(name);
      if (content) {
        source ||= name;
        parseThemeLines(content, regex);
      }
    }
  }

  const bg = raw.background || raw.base || raw.color0;
  const fg = raw.bright_foreground || raw.foreground || raw.text || raw.color7 || raw.color15;
  if (!bg || !fg) return null;

  const accent = raw.accent || raw.blue || raw.color4 || raw.color12 || '#7aa2f7';
  const accentHover = raw.bright_blue || raw.color12 || mixHex(accent, fg, 0.22);
  const muted = raw.dark_foreground || raw.muted || raw.color8 || mixHex(fg, bg, 0.55);
  // Omarchy colors.toml supplies dark_background and lighter_background
  const surface = raw.dark_background || raw.surface || mixHex(bg, isLight ? '#ffffff' : '#000000', 0.16);
  const surfaceCard = raw.lighter_background || raw['surface_card'] || mixHex(bg, fg, 0.06);
  // Omarchy colors.toml key is "selection"
  const selected = raw.selection || raw.selection_background || raw.selected || mixHex(bg, accent, 0.2);
  const done = raw.muted || raw.dark_foreground || raw.color8 || mixHex(fg, bg, 0.68);
  const error = raw.red || raw.color1 || raw.color9 || '#f7768e';
  const success = raw.green || raw.color2 || raw.color10 || '#9ece6a';

  return {
    source,
    name: themeName,
    mode: isLight ? 'light' : 'dark',
    palette: {
      '--bg': bg,
      '--surface': surface,
      '--surface-card': surfaceCard,
      '--fg': fg,
      '--muted': muted,
      '--accent': accent,
      '--accent-hover': accentHover,
      '--selected': selected,
      '--done': done,
      '--error': error,
      '--success': success,
    },
  };
}

function watchOmarchyTheme(onThemeChanged, dirsOverride = null) {
  let watcher = null;
  let parentWatcher = null;
  let retryTimer = null;
  let debounceTimer = null;
  let isClosed = false;

  // On non-Omarchy installations, return immediately with a no-op closer.
  // This avoids running idle timers or filesystem watches on systems without Omarchy.
  if (!dirsOverride && !isOmarchySystem()) {
    return {
      close: () => {
        isClosed = true;
      },
    };
  }

  const notify = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (isClosed) return;
      const theme = readOmarchyTheme(dirsOverride);
      if (typeof onThemeChanged === 'function') {
        onThemeChanged(theme);
      }
    }, 200);
  };

  const attachWatcher = () => {
    if (isClosed || watcher) return;
    const { currentDir } = dirsOverride || getOmarchyDirs();

    if (!fs.existsSync(currentDir)) {
      // If the parent ~/.local/state/omarchy exists, watch it event-driven
      // rather than polling.
      const parentDir = path.dirname(currentDir);
      if (fs.existsSync(parentDir) && !parentWatcher) {
        try {
          parentWatcher = fs.watch(parentDir, { persistent: false }, () => {
            if (fs.existsSync(currentDir)) {
              try { parentWatcher?.close(); } catch {}
              parentWatcher = null;
              attachWatcher();
            }
          });
          parentWatcher.on('error', () => {
            try { parentWatcher?.close(); } catch {}
            parentWatcher = null;
          });
          return;
        } catch {}
      }

      // If parent dir doesn't exist yet, retry with an upper bound (max 10 retries over 50s)
      if (!retryTimer) {
        let attempts = 0;
        retryTimer = setInterval(() => {
          attempts++;
          if (isClosed || attempts > 10) {
            clearInterval(retryTimer);
            retryTimer = null;
            return;
          }
          const { currentDir: checkDir } = dirsOverride || getOmarchyDirs();
          if (fs.existsSync(checkDir)) {
            clearInterval(retryTimer);
            retryTimer = null;
            attachWatcher();
          }
        }, 5000);
        if (retryTimer.unref) retryTimer.unref();
      }
      return;
    }

    try {
      try {
        watcher = fs.watch(currentDir, { recursive: true, persistent: false }, () => {
          notify();
        });
      } catch {
        watcher = fs.watch(currentDir, { persistent: false }, () => {
          notify();
        });
      }

      watcher.on('error', () => {
        try {
          watcher?.close();
        } catch {}
        watcher = null;
        if (!isClosed) {
          setTimeout(attachWatcher, 3000);
        }
      });
    } catch (err) {
      console.error('Failed to watch Omarchy theme directory:', err);
      if (!isClosed) {
        setTimeout(attachWatcher, 5000);
      }
    }
  };

  attachWatcher();

  return {
    close: () => {
      isClosed = true;
      clearTimeout(debounceTimer);
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
      if (parentWatcher) {
        try {
          parentWatcher.close();
        } catch {}
        parentWatcher = null;
      }
      if (watcher) {
        try {
          watcher.close();
        } catch {}
        watcher = null;
      }
    },
  };
}

module.exports = {
  normalizeHex,
  mixHex,
  isOmarchySystem,
  getOmarchyDirs,
  readOmarchyTheme,
  watchOmarchyTheme,
};
