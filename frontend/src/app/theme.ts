import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
const KEY = 'alfa-theme';

function read(): Theme {
  try {
    return (localStorage.getItem(KEY) as Theme) || 'light';
  } catch {
    return 'light';
  }
}

export function applyStoredTheme() {
  document.documentElement.classList.toggle('dark', read() === 'dark');
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(read);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* noop */
    }
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}
