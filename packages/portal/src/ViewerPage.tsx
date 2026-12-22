import { useEffect, useRef, useState } from 'react';
import { OpenIcon, ReloadIcon } from './icons.tsx';
import {
  addressOf,
  canOpen,
  filesOf,
  STATUS,
  type FormatState,
  type ModelState,
  type PrismState,
  type ViewerEntry,
  type ViewerState,
} from './prism.ts';
import { filesAddress, go, Link, viewerAddress, type Page } from './router.tsx';

/**
 * The viewer of the page, and those that were open before it: they stay loaded, so that going back
 * to one finds it as it was left.
 */
export function ViewerPages({ state, page }: { state: PrismState; page: Page }) {
  const [visited, setVisited] = useState<Record<string, string | undefined>>({});
  const id = page.name === 'viewer' ? page.id : undefined;
  const entry = page.name === 'viewer' ? page.entry : undefined;
  if (id !== undefined && (!(id in visited) || (entry !== undefined && visited[id] !== entry)))
    setVisited({ ...visited, [id]: entry });

  if (id !== undefined && !state.viewers.some((viewer) => viewer.id === id))
    return (
      <div className="page">
        <h1>There is no viewer “{id}”</h1>
        <p>
          The <Link href="/">overview</Link> lists those that run here.
        </p>
      </div>
    );
  return state.viewers
    .filter((viewer) => viewer.id in visited)
    .map((viewer) => (
      <ViewerPage
        key={viewer.id}
        viewer={viewer}
        entry={viewer.entries.find(({ path }) => path === visited[viewer.id]) ?? viewer.entries[0]}
        formats={filesOf(viewer, state.formats)}
        model={state.model}
        active={viewer.id === id}
      />
    ));
}

interface Props {
  viewer: ViewerState;
  entry: ViewerEntry | undefined;
  formats: FormatState[];
  model: ModelState;
  active: boolean;
}

function ViewerPage({ viewer, entry, formats, model, active }: Props) {
  const [loads, setLoads] = useState(0);
  const address = entry === undefined ? undefined : addressOf(viewer, entry);
  const opens = canOpen(viewer) && address !== undefined;
  return (
    <section
      className={active ? 'viewer' : 'viewer viewer-behind'}
      data-area={viewer.area}
      aria-label={viewer.title}
      inert={!active}
    >
      <div className="viewer-bar">
        <h1>{viewer.title}</h1>
        {viewer.entries.length > 1 && (
          <select
            aria-label="What to show"
            value={entry?.path}
            onChange={(event) => go(viewerAddress(viewer.id, event.target.value))}
          >
            {viewer.entries.map(({ path, label }) => (
              <option key={path} value={path}>
                {label}
              </option>
            ))}
          </select>
        )}
        {viewer.entries.length === 1 && viewer.kind === 'files' && (
          <span className="quiet">{viewer.entries[0]!.label}</span>
        )}
        <span className="viewer-status" role="status">
          {viewer.status !== 'ready' && STATUS[viewer.status]}
          {viewer.status === 'ready' && model.status !== 'valid' && 'Shows the last valid model'}
        </span>
        {formats.length > 0 && (
          <Link href={filesAddress(formats[0]!.id)} className="viewer-link">
            Files
          </Link>
        )}
        {opens && (
          <>
            <button
              type="button"
              className="button-icon"
              title="Reload"
              onClick={() => setLoads(loads + 1)}
            >
              <ReloadIcon />
              <span className="hidden">Reload</span>
            </button>
            <a
              className="button-icon"
              href={address}
              target="_blank"
              rel="noreferrer"
              title="Open in a tab of its own"
            >
              <OpenIcon />
              <span className="hidden">Open in a tab of its own</span>
            </a>
          </>
        )}
      </div>
      {viewer.status === 'failed' && viewer.message !== undefined && (
        <div className="notice notice-error" role="alert">
          <strong>
            {opens
              ? `${viewer.title} could not follow the last change, and shows the model before it.`
              : `${viewer.title} could not open the model.`}
          </strong>
          <pre>{viewer.message}</pre>
        </div>
      )}
      {opens ? (
        <Frame key={`${address} ${loads}`} viewer={viewer} address={address} />
      ) : (
        viewer.status !== 'failed' && <Placeholder viewer={viewer} model={model} />
      )}
    </section>
  );
}

function Frame({ viewer, address }: { viewer: ViewerState; address: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [shown, setShown] = useState(viewer.revision);
  const [loads, setLoads] = useState(0);
  const { revision, follows, kind } = viewer;
  const loadAgain = (): void => {
    setShown(revision);
    setLoads((count) => count + 1);
  };
  useEffect(() => {
    if (revision === shown || follows === 'notice') return;
    setShown(revision);
    if (follows === 'itself') return;
    // Loaded again in place, a page keeps its own position, such as the open view of LikeC4. The
    // page of a service is of another origin, which only a new frame can load again.
    if (kind === 'service') setLoads((count) => count + 1);
    else frame.current?.contentWindow?.location.reload();
  }, [revision, shown, follows, kind]);
  return (
    <>
      {follows === 'notice' && revision !== shown && (
        <div className="notice notice-action" role="status">
          <span>The model changed. {viewer.title} shows the change on the next page you open.</span>
          <button type="button" className="button" onClick={loadAgain}>
            Load again
          </button>
        </div>
      )}
      <iframe
        key={loads}
        ref={frame}
        src={address}
        title={viewer.title}
        allow="fullscreen; clipboard-write"
      />
    </>
  );
}

function Placeholder({ viewer, model }: { viewer: ViewerState; model: ModelState }) {
  const waitsForModel =
    viewer.status === 'waiting' && ['missing', 'invalid'].includes(model.status);
  return (
    <div className="placeholder">
      <h2>
        {waitsForModel
          ? 'Waiting for a valid model'
          : {
              waiting: `Preparing ${viewer.title}`,
              ready: 'Nothing to show',
              updating: `Preparing ${viewer.title}`,
              empty: 'Nothing to show',
              failed: 'Failed',
              offline: `${viewer.title} is not running`,
            }[viewer.status]}
      </h2>
      <p>
        {waitsForModel ? (
          <>
            The <Link href="/">overview</Link> lists what is wrong with it.
          </>
        ) : viewer.status === 'waiting' ? (
          'It opens here by itself when the export is done.'
        ) : viewer.status === 'offline' ? (
          viewer.message
        ) : (
          `The model has nothing that ${viewer.title} shows. ${viewer.summary}`
        )}
      </p>
    </div>
  );
}
