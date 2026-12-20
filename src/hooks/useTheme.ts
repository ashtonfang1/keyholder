import { useCallback, useEffect, useState } from 'react';
import type { ThemeId } from '../types';

export const THEME_OPTIONS: { id: ThemeId; label: string; note: string }[] = [
  { id: 'dusk', label: 'Dusk', note: 'Ink and tangerine' },
  { id: 'harbor', label: 'Harbor', note: 'Paper and teal' },
  { id: 'ember', label: 'Ember', note: 'Plum and amber' }
];

const THEME_COLORS: Record<ThemeId, string> = {
  dusk: '#0b1120',
  harbor: '#eef3f1',
  ember: '#140d10'
};

function isTheme(value: string | null): value is ThemeId {
  return value === 'dusk' || value === 'harbor' || value === 'ember';
}

function readStoredTheme(): ThemeId {
  try {
    const stored = window.localStorage.getItem('keyholder-theme');
    if (isTheme(stored)) return stored;
  } catch {
    // Storage can be blocked in private windows. Fall back to the default theme.
  }
  return 'dusk';
}

export function useTheme(): [ThemeId, (theme: ThemeId) => void] {
  const [theme, setThemeState] = useState<ThemeId>(() => readStoredTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
    try {
      window.localStorage.setItem('keyholder-theme', theme);
    } catch {
      // Ignore storage failures.
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemeId) => setThemeState(next), []);
  return [theme, setTheme];
}
