const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {
  normalizeHex,
  mixHex,
  isOmarchySystem,
  getOmarchyDirs,
  readOmarchyTheme,
  watchOmarchyTheme,
} = require('../src/omarchyTheme');
const { applyThemeToDocument, THEME_PRESETS } = require('../src/utils/themes');

describe('omarchyTheme module', () => {
  it('normalizeHex formats 6-digit hex values correctly', () => {
    assert.strictEqual(normalizeHex('#1a1b26'), '#1a1b26');
    assert.strictEqual(normalizeHex('0x1A1B26'), '#1a1b26');
    assert.strictEqual(normalizeHex('#FFF'), null);
    assert.strictEqual(normalizeHex('invalid'), null);
    assert.strictEqual(normalizeHex(null), null);
  });

  it('mixHex blends two colors with weighted ratio', () => {
    const mixed = mixHex('#000000', '#ffffff', 0.5);
    assert.strictEqual(mixed, '#808080');
    assert.strictEqual(mixHex('#ff0000', null), '#ff0000');
    assert.strictEqual(mixHex(null, '#00ff00'), '#00ff00');
  });

  it('getOmarchyDirs prefers XDG_STATE_HOME (~/.local/state/omarchy/current)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-test-'));
    const stateHome = path.join(tmp, 'state');
    const configHome = path.join(tmp, 'config');
    process.env.XDG_STATE_HOME = stateHome;
    process.env.XDG_CONFIG_HOME = configHome;

    try {
      // Create state dir
      fs.mkdirSync(path.join(stateHome, 'omarchy', 'current', 'theme'), { recursive: true });
      fs.mkdirSync(path.join(configHome, 'omarchy', 'current', 'theme'), { recursive: true });

      const dirs = getOmarchyDirs();
      assert.strictEqual(dirs.currentDir, path.join(stateHome, 'omarchy', 'current'));
      assert.strictEqual(dirs.themeDir, path.join(stateHome, 'omarchy', 'current', 'theme'));
    } finally {
      delete process.env.XDG_STATE_HOME;
      delete process.env.XDG_CONFIG_HOME;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('getOmarchyDirs falls back to ~/.config/omarchy/current if state does not exist', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-test-'));
    const stateHome = path.join(tmp, 'state');
    const configHome = path.join(tmp, 'config');
    process.env.XDG_STATE_HOME = stateHome;
    process.env.XDG_CONFIG_HOME = configHome;

    try {
      // Only create config dir
      fs.mkdirSync(path.join(configHome, 'omarchy', 'current', 'theme'), { recursive: true });

      const dirs = getOmarchyDirs();
      assert.strictEqual(dirs.currentDir, path.join(configHome, 'omarchy', 'current'));
      assert.strictEqual(dirs.themeDir, path.join(configHome, 'omarchy', 'current', 'theme'));
    } finally {
      delete process.env.XDG_STATE_HOME;
      delete process.env.XDG_CONFIG_HOME;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('readOmarchyTheme parses standard Omarchy colors.toml correctly', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-theme-'));
    const currentDir = path.join(tmp, 'current');
    const themeDir = path.join(currentDir, 'theme');
    fs.mkdirSync(themeDir, { recursive: true });

    // Write theme.name
    fs.writeFileSync(path.join(currentDir, 'theme.name'), 'Tokyo Night\n');

    // Write standard Omarchy colors.toml matching Tokyo Night
    const colorsToml = `
mode = "dark"

accent = "#7aa2f7"
selection = "#292e42"
muted = "#414868"

background = "#1a1b26"
dark_background = "#13141c"
darker_background = "#0e0e14"
lighter_background = "#24283b"

foreground = "#a9b1d6"
dark_foreground = "#565f89"
light_foreground = "#b4bee6"
bright_foreground = "#c0caf5"

red = "#f7768e"
yellow = "#e0af68"
green = "#9ece6a"
blue = "#7aa2f7"
bright_blue = "#7da6ff"
`;
    fs.writeFileSync(path.join(themeDir, 'colors.toml'), colorsToml);

    const theme = readOmarchyTheme({ currentDir, themeDir });
    assert.ok(theme);
    assert.strictEqual(theme.name, 'Tokyo Night');
    assert.strictEqual(theme.source, 'colors.toml');
    assert.strictEqual(theme.mode, 'dark');

    // Palette assertions verifying Omarchy-native mapping
    assert.strictEqual(theme.palette['--bg'], '#1a1b26');
    assert.strictEqual(theme.palette['--surface'], '#13141c'); // from dark_background
    assert.strictEqual(theme.palette['--surface-card'], '#24283b'); // from lighter_background
    assert.strictEqual(theme.palette['--fg'], '#c0caf5'); // bright_foreground prioritized
    assert.strictEqual(theme.palette['--accent'], '#7aa2f7');
    assert.strictEqual(theme.palette['--accent-hover'], '#7da6ff'); // from bright_blue
    assert.strictEqual(theme.palette['--selected'], '#292e42'); // from selection
    assert.strictEqual(theme.palette['--done'], '#414868'); // from muted
    assert.strictEqual(theme.palette['--error'], '#f7768e'); // from red
    assert.strictEqual(theme.palette['--success'], '#9ece6a'); // from green

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('readOmarchyTheme handles light.mode file', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-light-'));
    const currentDir = path.join(tmp, 'current');
    const themeDir = path.join(currentDir, 'theme');
    fs.mkdirSync(themeDir, { recursive: true });

    fs.writeFileSync(path.join(themeDir, 'light.mode'), '');
    fs.writeFileSync(
      path.join(themeDir, 'colors.toml'),
      `background = "#ffffff"\nforeground = "#000000"\naccent = "#0055ff"\n`
    );

    const theme = readOmarchyTheme({ currentDir, themeDir });
    assert.ok(theme);
    assert.strictEqual(theme.mode, 'light');

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('readOmarchyTheme returns null when themeDir does not exist', () => {
    const nonExistent = path.join(os.tmpdir(), 'non-existent-dir-' + Date.now());
    const theme = readOmarchyTheme({ currentDir: nonExistent, themeDir: path.join(nonExistent, 'theme') });
    assert.strictEqual(theme, null);
  });

  it('watchOmarchyTheme notifies on file changes and cleans up on close', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omarchy-watch-'));
    const currentDir = path.join(tmp, 'current');
    const themeDir = path.join(currentDir, 'theme');
    fs.mkdirSync(themeDir, { recursive: true });

    fs.writeFileSync(
      path.join(themeDir, 'colors.toml'),
      `background = "#1a1b26"\nforeground = "#c0caf5"\n`
    );

    let changedTheme = null;
    const watcher = watchOmarchyTheme((theme) => {
      changedTheme = theme;
    }, { currentDir, themeDir });

    try {
      // Modify theme file to trigger inotify
      fs.writeFileSync(
        path.join(themeDir, 'colors.toml'),
        `background = "#2e3440"\nforeground = "#eceff4"\n`
      );

      // Wait up to 1 second for watcher debounce (200ms)
      for (let i = 0; i < 20; i++) {
        if (changedTheme) break;
        await new Promise((r) => setTimeout(r, 50));
      }

      assert.ok(changedTheme);
      assert.strictEqual(changedTheme.palette['--bg'], '#2e3440');
    } finally {
      watcher.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('safely handles non-Omarchy systems without background timers or resource leaks', () => {
    // Force non-Omarchy environment by temporarily wiping relevant env vars
    const prevOmarchy = process.env.OMARCHY_PATH;
    const prevTheme = process.env.OMARCHY_THEME_PATH;
    const prevState = process.env.OMARCHY_STATE_DIR;
    delete process.env.OMARCHY_PATH;
    delete process.env.OMARCHY_THEME_PATH;
    delete process.env.OMARCHY_STATE_DIR;

    try {
      // If neither /usr/share/omarchy nor local omarchy directories exist,
      // it should identify as non-Omarchy.
      const isOmarchy = isOmarchySystem();
      if (!isOmarchy) {
        // 1. readOmarchyTheme returns null safely
        assert.strictEqual(readOmarchyTheme(), null);

        // 2. watchOmarchyTheme returns immediately without setting any interval
        let called = false;
        const watcher = watchOmarchyTheme(() => { called = true; });
        assert.strictEqual(typeof watcher.close, 'function');
        watcher.close();
        assert.strictEqual(called, false);
      }
    } finally {
      if (prevOmarchy !== undefined) process.env.OMARCHY_PATH = prevOmarchy;
      if (prevTheme !== undefined) process.env.OMARCHY_THEME_PATH = prevTheme;
      if (prevState !== undefined) process.env.OMARCHY_STATE_DIR = prevState;
    }
  });

  it('omarchy-auto preset falls back to Tokyo Night palette when omarchyTheme is null', () => {
    const mockStyle = new Map();
    const mockRoot = {
      style: {
        setProperty: (k, v) => mockStyle.set(k, v),
      },
      dataset: {},
    };
    global.document = { documentElement: mockRoot };

    try {
      applyThemeToDocument('omarchy-auto', null);
      assert.strictEqual(mockRoot.dataset.theme, 'omarchy-auto');
      assert.strictEqual(mockStyle.get('--bg'), '#1a1b26');
      assert.strictEqual(mockStyle.get('--surface'), '#16161e');
      assert.strictEqual(mockStyle.get('--fg'), '#c0caf5');
      assert.strictEqual(mockStyle.get('--accent'), '#7aa2f7');
      assert.strictEqual(mockStyle.get('--error'), '#f7768e');
      assert.strictEqual(mockStyle.get('--success'), '#9ece6a');
    } finally {
      delete global.document;
    }
  });
});
