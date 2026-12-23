// The colors: those of the system, or the ones chosen here.

import { useState } from 'react';
import { ThemeIcon } from './icons.tsx';

const THEMES = ['system', 'light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

function chosen(): Theme {
  try {
    return THEMES.find((name) => name === localStorage.getItem('prism.theme')) ?? 'system';
  } catch {
    // Storage can be turned off in the browser; the choice then lasts until the page is closed.
    return 'system';
  }
}

export function showTheme(theme: Theme = chosen()): void {
  document.documentElement.dataset.theme = theme;
}

export function ThemeButton() {
  const [theme, setTheme] = useState(chosen);
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
  const label = `Colors: ${theme}. Change to ${next}`;
  const change = (): void => {
    setTheme(next);
    showTheme(next);
    try {
      localStorage.setItem('prism.theme', next);
    } catch {
      // See above.
    }
  };
  return (
    <button
      type="button"
      className="button button-icon"
      aria-label={label}
      title={label}
      onClick={change}
    >
      <ThemeIcon />
    </button>
  );
}
