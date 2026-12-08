export const themes = [
  { id: 'default', label: '浅蓝绿（默认）' },
  { id: 'mist', label: '雾蓝' },
  { id: 'mint', label: '薄荷绿' },
  { id: 'lavender', label: '淡薰衣草' },
  { id: 'dark', label: '深色' },
] as const;

export type Theme = typeof themes[number]['id'];
const themeKey = 'paper-workbench.theme';

export function initializeTheme() {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(themeKey);
  } catch {
    // The app can still render when browser storage is unavailable.
  }
  document.documentElement.dataset.theme = themes.find(theme => theme.id === stored)?.id ?? 'default';
}

export function currentTheme(): Theme {
  return themes.find(theme => theme.id === document.documentElement.dataset.theme)?.id ?? 'default';
}

export function saveTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(themeKey, theme);
}
