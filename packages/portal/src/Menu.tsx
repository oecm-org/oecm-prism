import { useEffect, useState } from 'react';
import { FilesIcon, Mark, MenuIcon, OverviewIcon, ThemeIcon } from './icons.tsx';
import { byArea, count, STATUS, type PrismState } from './prism.ts';
import { filesAddress, Link, viewerAddress, type Page } from './router.tsx';

interface Props {
  state: PrismState | undefined;
  page: Page;
  open: boolean;
  onToggle(): void;
}

export function Menu({ state, page, open, onToggle }: Props) {
  const current = (is: boolean) => (is ? ('page' as const) : undefined);
  const label = open ? 'Close the menu' : 'Open the menu';
  return (
    <header className="menu">
      <div className="menu-head">
        <Link href="/" className="brand" aria-label="OECM Prism, overview">
          <Mark />
          <span className="when-open">OECM Prism</span>
        </Link>
        <button type="button" className="button-icon" onClick={onToggle} title={label}>
          <MenuIcon />
          <span className="hidden">{label}</span>
        </button>
      </div>
      <nav aria-label="Viewers" className="when-open">
        <Link href="/" aria-current={current(page.name === 'overview')} className="menu-item">
          <OverviewIcon /> Overview
        </Link>
        <Link
          href={filesAddress()}
          aria-current={current(page.name === 'files')}
          className="menu-item"
        >
          <FilesIcon /> Exported files
        </Link>
        {byArea(state?.viewers ?? []).map(([area, viewers]) => (
          <section key={area} data-area={area} aria-labelledby={`area-${area}`}>
            <h2 id={`area-${area}`}>{area}</h2>
            {viewers.map((viewer) => (
              <Link
                key={viewer.id}
                href={viewerAddress(viewer.id)}
                className="menu-item"
                data-status={viewer.status}
                aria-current={current(page.name === 'viewer' && page.id === viewer.id)}
              >
                <span className="swatch" />
                <span className="menu-title">{viewer.title}</span>
                {viewer.status !== 'ready' && (
                  <span className="menu-status">
                    {viewer.status === 'empty' ? 'Empty' : STATUS[viewer.status]}
                  </span>
                )}
              </Link>
            ))}
          </section>
        ))}
      </nav>
      <div className="menu-foot when-open">
        {state !== undefined && <ModelLine state={state} />}
        <ThemeButton />
      </div>
    </header>
  );
}

function ModelLine({ state: { model, busy } }: { state: PrismState }) {
  const errors = model.problems.filter(({ severity }) => severity === 'error').length;
  const text = {
    waiting: 'Reading the model',
    missing: 'No model found',
    invalid: `${count(errors, 'error')} in the model`,
    valid: 'Up to date',
  }[model.status];
  return (
    <Link href="/" className="model-line" data-status={busy ? 'busy' : model.status}>
      <span className="model-name">{model.name ?? 'No model'}</span>
      <span className="model-status">{busy ? 'Exporting' : text}</span>
    </Link>
  );
}

const THEMES = ['system', 'light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

function ThemeButton() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return THEMES.find((name) => name === localStorage.getItem('prism.theme')) ?? 'system';
    } catch {
      return 'system';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('prism.theme', theme);
    } catch {
      // Without storage the choice lasts until the page is closed.
    }
  }, [theme]);
  const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
  const label = `Colors: ${theme}. Change to ${next}`;
  return (
    <button type="button" className="button-icon" title={label} onClick={() => setTheme(next)}>
      <ThemeIcon />
      <span className="hidden">{label}</span>
    </button>
  );
}
