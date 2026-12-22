import { useEffect, useState } from 'react';
import { FilesPage } from './FilesPage.tsx';
import { Menu } from './Menu.tsx';
import { Overview } from './Overview.tsx';
import { useConnection } from './prism.ts';
import { usePage } from './router.tsx';
import { ViewerPages } from './ViewerPage.tsx';

const NARROW = '(max-width: 760px)';

export function App() {
  const { state, connected } = useConnection();
  const page = usePage();
  // On a narrow screen the menu lies over the page, so it starts closed there.
  const [open, setOpen] = useState(
    () => !matchMedia(NARROW).matches && read('prism.menu') !== 'closed',
  );
  const toggle = (): void => {
    if (!matchMedia(NARROW).matches) write('prism.menu', open ? 'closed' : 'open');
    setOpen(!open);
  };
  const address = JSON.stringify(page);
  useEffect(() => {
    if (matchMedia(NARROW).matches) setOpen(false);
  }, [address]);

  const viewer =
    page.name === 'viewer' ? state?.viewers.find(({ id }) => id === page.id) : undefined;
  const title = page.name === 'files' ? 'Files' : viewer?.title;
  const model = state?.model.name;
  useEffect(() => {
    document.title = [title, model, 'OECM Prism'].filter(Boolean).join(' – ');
  }, [title, model]);

  return (
    <div className={open ? 'app' : 'app app-closed'}>
      <Menu state={state} page={page} open={open} onToggle={toggle} />
      <main>
        {!connected && (
          <p className="notice notice-error" role="status">
            Prism does not answer. What is open stays as it is until the connection is back.
          </p>
        )}
        {state !== undefined && (
          <>
            {page.name === 'overview' && <Overview state={state} />}
            {page.name === 'files' && (
              <FilesPage formats={state.formats} format={page.format} path={page.path} />
            )}
            <ViewerPages state={state} page={page} />
          </>
        )}
      </main>
    </div>
  );
}

// Storage can be turned off in the browser; the menu then forgets, and works all the same.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // See above.
  }
}
