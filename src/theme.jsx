import { useCallback, useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const KEY = 'lumina-theme';
const read = () => { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
const listeners = new Set();
let current = read();

export function setTheme(next) {
  current = next;
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(KEY, next); } catch { /* private mode: theme just won't persist */ }
  listeners.forEach((fn) => fn(next));
}

export function useTheme() {
  const [theme, set] = useState(current);
  useEffect(() => { listeners.add(set); return () => listeners.delete(set); }, []);
  const toggle = useCallback(() => setTheme(current === 'dark' ? 'light' : 'dark'), []);
  return { theme, toggle };
}

export function ThemeToggle({ label = false }) {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button className={`btn ${label ? '' : 'icon ghost'}`} onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`} data-testid="theme-toggle">
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}{label && <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>}
    </button>
  );
}
