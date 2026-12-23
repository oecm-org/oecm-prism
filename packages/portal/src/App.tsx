import { useEffect } from 'react';
import { FilesPage } from './FilesPage.tsx';
import { Home } from './Home.tsx';
import { useConnection } from './prism.ts';
import { usePage } from './router.tsx';
import { ViewerPages } from './ViewerPage.tsx';

export function App() {
  const { state, connected } = useConnection();
  const page = usePage();
  const viewer =
    page.name === 'viewer' ? state?.viewers.find(({ id }) => id === page.id) : undefined;
  const title = page.name === 'files' ? 'Files' : viewer?.title;
  const model = state?.model.name;
  useEffect(() => {
    document.title = [title, model, 'OECM Prism'].filter(Boolean).join(' – ');
  }, [title, model]);

  return (
    <div className="app">
      {!connected && (
        <p className="notice" role="status">
          Prism does not answer. What is open stays as it is.
        </p>
      )}
      <main>
        {state !== undefined && (
          <>
            <Home state={state} active={page.name === 'home'} />
            {page.name === 'files' && (
              <FilesPage state={state} format={page.format} path={page.path} />
            )}
            <ViewerPages state={state} page={page} />
          </>
        )}
      </main>
    </div>
  );
}
