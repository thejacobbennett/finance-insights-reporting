import { useSyncExternalStore } from 'react';

/**
 * The app's look: "modern" (the default: minimal cards, icon rail, light or dark) or "classic" (the
 * original report style). Kept per browser, and applied as `data-ui` / `data-mode` on <html> so the
 * stylesheet (`main.css`, the Modern section) can restyle every page from one place.
 */
export type Ui = 'classic' | 'modern';
export type Mode = 'light' | 'dark';
export interface Theme {
  ui: Ui;
  mode: Mode;
}

const KEY = 'ecc-theme';
const listeners = new Set<() => void>();

function read(): Theme {
  try {
    // Default (nothing chosen yet): Modern · Light.
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Theme> | null;
    return { ui: t?.ui === 'classic' ? 'classic' : 'modern', mode: t?.mode === 'dark' ? 'dark' : 'light' };
  } catch {
    return { ui: 'modern', mode: 'light' };
  }
}

let current = read();

/** Puts the theme on <html>. Classic is always light. */
export function applyTheme(t: Theme = current) {
  const el = document.documentElement;
  el.dataset.ui = t.ui;
  el.dataset.mode = t.ui === 'modern' ? t.mode : 'light';
  el.style.colorScheme = el.dataset.mode;
}

export function setTheme(next: Partial<Theme>) {
  current = { ...current, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private windows: the choice lasts for this visit only.
  }
  applyTheme();
  listeners.forEach((l) => l());
}

export function useTheme(): Theme & { set: typeof setTheme } {
  const t = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current
  );
  return { ...t, set: setTheme };
}
