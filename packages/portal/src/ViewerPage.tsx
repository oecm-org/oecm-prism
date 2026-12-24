import { useEffect, useRef, useState } from 'react';
import { Bar } from './Bar.tsx';
import { DownIcon, FilesIcon, OpenIcon, ReloadIcon } from './icons.tsx';
import {
  addressOf,
  canOpen,
  filesOf,
  STATUS,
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
      <section className="screen" aria-label={id}>
        <Bar title={id} viewers={state.viewers} />
        <div className="placeholder">
          <h2>There is no viewer “{id}”</h2>
        </div>
      </section>
    );
  return state.viewers
    .filter((viewer) => viewer.id in visited)
    .map((viewer) => (
      <ViewerPage
        key={viewer.id}
        state={state}
        viewer={viewer}
        entry={viewer.entries.find(({ path }) => path === visited[viewer.id]) ?? viewer.entries[0]}
        active={viewer.id === id}
      />
    ));
}

interface Props {
  state: PrismState;
  viewer: ViewerState;
  entry: ViewerEntry | undefined;
  active: boolean;
}

function ViewerPage({ state, viewer, entry, active }: Props) {
  const { model, viewers, formats } = state;
  const [loads, setLoads] = useState(0);
  const [stale, setStale] = useState(false);
  const address = entry === undefined ? undefined : addressOf(viewer, entry);
  const opens = canOpen(viewer) && address !== undefined;
  const load = (): void => setLoads(loads + 1);
  const failed = opens && viewer.status === 'failed';
  const problem = failed ? (viewer.message ?? '') : opens ? viewer.message : undefined;
  const [reads, setReads] = useState(false);
  const files = filesOf(viewer, formats)[0];
  return (
    <section
      className={active ? 'screen' : 'screen behind'}
      aria-label={viewer.title}
      inert={!active}
    >
      <Bar title={viewer.title} viewers={viewers} current={viewer}>
        {viewer.entries.length > 1 ? (
          <select
            className="bar-source"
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
        ) : (
          viewer.kind === 'files' && <span className="bar-source quiet">{entry?.label}</span>
        )}
        <div className="bar-status" role="status">
          {problem !== undefined ? (
            <button
              type="button"
              className="bar-button bad"
              aria-expanded={reads}
              onClick={() => setReads(!reads)}
            >
              {failed ? 'Failed, shows the model before it' : 'Not everything is shown'}
              <DownIcon />
            </button>
          ) : stale ? (
            <>
              Model changed
              <button type="button" className="bar-load" onClick={load}>
                Load again
              </button>
            </>
          ) : opens && viewer.status !== 'ready' ? (
            STATUS[viewer.status]
          ) : opens && ['invalid', 'missing'].includes(model.status) ? (
            <Link href="/" className="bar-button bad">
              Last valid model
            </Link>
          ) : null}
        </div>
        <div className="bar-actions">
          {files !== undefined && (
            <Link
              href={filesAddress(files.id)}
              className="bar-button bar-icon"
              aria-label="Files"
              title="Files"
            >
              <FilesIcon />
            </Link>
          )}
          {opens && (
            <>
              <button
                type="button"
                className="bar-button bar-icon"
                aria-label="Reload"
                title="Reload"
                onClick={load}
              >
                <ReloadIcon />
              </button>
              <a
                className="bar-button bar-icon"
                href={address}
                target="_blank"
                rel="noreferrer"
                aria-label="Open in a new tab"
                title="Open in a new tab"
              >
                <OpenIcon />
              </a>
            </>
          )}
        </div>
      </Bar>
      {problem !== undefined && reads && <pre className="notice">{problem}</pre>}
      {opens ? (
        <Frame key={`${address} ${loads}`} viewer={viewer} address={address} onStale={setStale} />
      ) : (
        <Placeholder viewer={viewer} model={model} />
      )}
    </section>
  );
}

interface FrameProps {
  viewer: ViewerState;
  address: string;
  /** Tells whether the page shows an older model until it is loaded again. */
  onStale(stale: boolean): void;
}

function Frame({ viewer, address, onStale }: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [shown, setShown] = useState(viewer.revision);
  const [loads, setLoads] = useState(0);
  const { revision, follows, kind } = viewer;
  const stale = follows === 'notice' && revision !== shown;
  useEffect(() => {
    onStale(stale);
    return () => onStale(false);
  }, [stale, onStale]);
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
    <iframe
      key={loads}
      ref={frame}
      src={address}
      title={viewer.title}
      allow="fullscreen; clipboard-write"
    />
  );
}

/** What stands in the place of a viewer that has nothing to open. */
function Placeholder({ viewer, model }: { viewer: ViewerState; model: ModelState }) {
  const { title, status, message } = viewer;
  if (status === 'waiting' && ['missing', 'invalid'].includes(model.status))
    return (
      <div className="placeholder">
        <h2>Waiting for a valid model</h2>
        <p>
          <Link href="/">See what is wrong</Link>
        </p>
      </div>
    );
  return (
    <div className="placeholder">
      <h2>
        {
          {
            waiting: `Preparing ${title}`,
            updating: `Preparing ${title}`,
            ready: `Nothing for ${title} in the model`,
            empty: `Nothing for ${title} in the model`,
            failed: `${title} could not open the model`,
            offline: `${title} is not running`,
          }[status]
        }
      </h2>
      {status === 'offline' && <p>{message}</p>}
      {status === 'failed' && <pre>{message}</pre>}
    </div>
  );
}
