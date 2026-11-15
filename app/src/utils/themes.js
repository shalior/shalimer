// Theme presets & CSS custom-property helpers.
// Uses CSSOM setProperty so strict style-src 'self' CSP stays intact.

export const THEME_PRESETS = [
  {
    id: 'omarchy-auto',
    name: 'Omarchy Auto',
    description: 'Sync with active Omarchy desktop theme (falls back to Tokyo Night)',
    palette: {
      '--bg': '#1a1b26',
      '--surface': '#16161e',
      '--surface-card': '#1f2335',
      '--fg': '#c0caf5',
      '--muted': '#565f89',
      '--accent': '#7aa2f7',
      '--accent-hover': '#89b4fa',
      '--selected': '#283457',
      '--done': '#414868',
      '--error': '#f7768e',
      '--success': '#9ece6a',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    description: 'Deep indigo canvas with crisp ice-blue accents',
    palette: {
      '--bg': '#1a1b26',
      '--surface': '#16161e',
      '--surface-card': '#1f2335',
      '--fg': '#c0caf5',
      '--muted': '#565f89',
      '--accent': '#7aa2f7',
      '--accent-hover': '#89b4fa',
      '--selected': '#283457',
      '--done': '#414868',
      '--error': '#f7768e',
      '--success': '#9ece6a',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    description: 'Warm espresso dark slate with sapphire highlights',
    palette: {
      '--bg': '#1e1e2e',
      '--surface': '#181825',
      '--surface-card': '#313244',
      '--fg': '#cdd6f4',
      '--muted': '#6c7086',
      '--accent': '#89b4fa',
      '--accent-hover': '#b4befe',
      '--selected': '#313244',
      '--done': '#585b70',
      '--error': '#f38ba8',
      '--success': '#a6e3a1',
    },
  },
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    description: 'Retro warm charcoal with aqua & ochre contrast',
    palette: {
      '--bg': '#1d2021',
      '--surface': '#282828',
      '--surface-card': '#32302f',
      '--fg': '#ebdbb2',
      '--muted': '#928374',
      '--accent': '#83a598',
      '--accent-hover': '#8ec07c',
      '--selected': '#3c3836',
      '--done': '#665c54',
      '--error': '#fb4934',
      '--success': '#b8bb26',
    },
  },
  {
    id: 'rose-pine',
    name: 'Rose Pine',
    description: 'Soho velvet aubergine with iris and foam accents',
    palette: {
      '--bg': '#191724',
      '--surface': '#1f1d2e',
      '--surface-card': '#26233a',
      '--fg': '#e0def4',
      '--muted': '#6e6a86',
      '--accent': '#c4a7e7',
      '--accent-hover': '#ebbcba',
      '--selected': '#2a283e',
      '--done': '#524f67',
      '--error': '#eb6f92',
      '--success': '#9ccfd8',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    description: 'Arctic polar night with frost cyan accents',
    palette: {
      '--bg': '#2e3440',
      '--surface': '#242933',
      '--surface-card': '#3b4252',
      '--fg': '#eceff4',
      '--muted': '#7b88a1',
      '--accent': '#88c0d0',
      '--accent-hover': '#8fbcbb',
      '--selected': '#434c5e',
      '--done': '#616e88',
      '--error': '#bf616a',
      '--success': '#a3be8c',
    },
  },
];

export function getThemePreset(themeId) {
  return THEME_PRESETS.find((t) => t.id === themeId) || THEME_PRESETS[1];
}

export function applyThemeToDocument(themeId, omarchyData = null) {
  if (typeof document === 'undefined') return;
  const preset = getThemePreset(themeId);
  const tokens =
    themeId === 'omarchy-auto' && omarchyData?.palette
      ? { ...preset.palette, ...omarchyData.palette }
      : preset.palette;

  const root = document.documentElement;
  for (const [prop, val] of Object.entries(tokens)) {
    if (val) root.style.setProperty(prop, val);
  }
  root.dataset.theme = preset.id;
}

export function applyDensityToDocument(density) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density = density === 'compact' ? 'compact' : 'comfortable';
}
