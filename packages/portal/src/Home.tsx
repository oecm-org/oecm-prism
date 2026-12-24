import { Drawing, isLarge } from './Drawing.tsx';
import { FilesIcon, Mark, ReloadIcon } from './icons.tsx';
import {
  canOpen,
  count,
  exportAgain,
  showModel,
  STATUS,
  type ModelChoice,
  type ModelState,
  type PrismState,
  type ViewerState,
} from './prism.ts';
import { DEMO, filesAddress, Link, viewerAddress } from './router.tsx';
import { ThemeButton } from './theme.tsx';

/** All viewers as tiles. Like them, it stays where it was while another page is shown. */
export function Home({ state, active }: { state: PrismState; active: boolean }) {
  const { model, viewers, formats, busy, parts } = state;
  return (
    <div className={active ? 'screen home' : 'screen home behind'} inert={!active}>
      <header className="home-head">
        <Mark size={40} />
        <div className="home-title">
          <h1>{model.name ?? 'OECM Prism'}</h1>
          <ModelStatus state={state} />
        </div>
        <div className="home-actions">
          {state.models.length > 1 && <Models state={state} />}
          <Link href={filesAddress()} className="button">
            <FilesIcon /> Files
          </Link>
          {!DEMO && (
            <button
              type="button"
              className="button button-icon"
              aria-label="Export again"
              title="Export again"
              disabled={busy}
              onClick={() => void exportAgain()}
            >
              <ReloadIcon />
            </button>
          )}
          <ThemeButton />
        </div>
      </header>

      <Problems model={model} />

      <nav aria-label="Viewers" className="tiles">
        {viewers.map((viewer) => (
          <Tile key={viewer.id} viewer={viewer} model={model} />
        ))}
      </nav>

      <footer className="facts">
        {model.file !== undefined && <code>{model.file}</code>}
        {model.entities > 0 && (
          <span>
            {count(model.entities, 'entity', 'entities')}
            {model.version !== undefined && `, OECM ${model.version}`}
          </span>
        )}
        <span className="facts" role="group" aria-label="Versions">
          {parts.map(({ name, homepage, version, revision }) => (
            <span key={name}>
              {/* Who sees the demo may not see every one of the repositories. */}
              {DEMO ? (
                name
              ) : (
                <a
                  href={revision === undefined ? homepage : `${homepage}/commits/${revision}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {name}
                </a>
              )}{' '}
              {version} {revision !== undefined && <code>{revision.slice(0, 7)}</code>}
            </span>
          ))}
        </span>
        {formats.length === 0 && <span>Nothing exported yet</span>}
      </footer>
    </div>
  );
}

/** Changes to one of the examples, and back. */
function Models({ state: { models, shown } }: { state: PrismState }) {
  const option = ({ id, name }: ModelChoice) => (
    <option key={id} value={id}>
      {name}
    </option>
  );
  return (
    <select
      className="button"
      aria-label="Model"
      title="Model"
      value={shown}
      onChange={(event) => void showModel(event.target.value)}
    >
      {models.filter(({ example }) => !example).map(option)}
      <optgroup label="Examples">{models.filter(({ example }) => example).map(option)}</optgroup>
    </select>
  );
}

function Tile({ viewer, model }: { viewer: ViewerState; model: ModelState }) {
  const { id, title, area, summary, status } = viewer;
  const large = isLarge(id);
  const waits = status === 'waiting' && ['missing', 'invalid'].includes(model.status);
  return (
    <Link
      href={viewerAddress(id)}
      className={large ? 'tile tile-large' : 'tile'}
      data-area={area}
      data-status={status}
      data-closed={status !== 'waiting' && !canOpen(viewer) ? '' : undefined}
    >
      <Drawing id={id} large={large} />
      <span className="tile-text">
        <span className="tile-title">
          {title} <span className="area">{area}</span>
        </span>
        {status === 'ready' ? (
          <span className="quiet">{summary}</span>
        ) : (
          <span className="status">{waits ? 'Waiting for the model' : STATUS[status]}</span>
        )}
      </span>
    </Link>
  );
}

function ModelStatus({ state }: { state: PrismState }) {
  const { model, formats, busy, exportedAt, duration = 0 } = state;
  if (DEMO) return <p className="status">Demo</p>;
  const errors = model.problems.filter(({ severity }) => severity === 'error').length;
  const kept = formats.length > 0 ? ', showing the last valid model' : '';
  const text = {
    waiting: 'Reading the model',
    missing: `No model found${kept}`,
    invalid: `${count(errors, 'error')}${kept}`,
    valid: 'Up to date',
  }[model.status];
  return (
    <p
      className="status"
      role="status"
      data-status={busy ? 'busy' : model.status}
      title={
        exportedAt &&
        `Read at ${new Date(exportedAt).toLocaleTimeString()} in ${(duration / 1000).toFixed(1)} s`
      }
    >
      {busy ? 'Exporting' : text}
    </p>
  );
}

/** What is wrong with the model: errors at once, warnings when they are asked for. */
function Problems({ model }: { model: ModelState }) {
  if (model.problemCount === 0) return null;
  const more = model.problemCount - model.problems.length;
  const list = (
    <>
      <ol>
        {model.problems.map(({ severity, code, message, location }, index) => (
          <li key={index} data-severity={severity} title={code}>
            {location !== undefined && <code>{location}</code>}
            <span>{message}</span>
          </li>
        ))}
      </ol>
      {more > 0 && <p className="quiet">and {count(more, 'more problem')}</p>}
    </>
  );
  return model.status === 'valid' ? (
    <details className="problems">
      <summary>{count(model.problemCount, 'warning')}</summary>
      {list}
    </details>
  ) : (
    <section className="problems" aria-label="Problems of the model">
      {list}
    </section>
  );
}
