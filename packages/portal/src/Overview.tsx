import { ReloadIcon } from './icons.tsx';
import {
  byArea,
  count,
  exportAgain,
  filesOf,
  STATUS,
  type FormatState,
  type ModelState,
  type PrismState,
  type ViewerState,
} from './prism.ts';
import { filesAddress, Link, viewerAddress } from './router.tsx';

export function Overview({ state }: { state: PrismState }) {
  const { model, viewers, formats, busy, exportedAt, duration, parts } = state;
  return (
    <div className="page overview">
      <div className="page-head">
        <div>
          <h1>{model.name ?? 'OECM Prism'}</h1>
          <p className="facts">
            {model.file !== undefined && <code>{model.file}</code>}
            {model.version !== undefined && <span>OECM {model.version}</span>}
            {model.entities > 0 && <span>{count(model.entities, 'entity', 'entities')}</span>}
            {model.documents > 0 && <span>{count(model.documents, 'document')}</span>}
          </p>
        </div>
        <div className="page-actions">
          {exportedAt !== undefined && (
            <span className="quiet" role="status">
              {busy
                ? 'Exporting…'
                : `Read at ${new Date(exportedAt).toLocaleTimeString()} in ${((duration ?? 0) / 1000).toFixed(1)} s`}
            </span>
          )}
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void exportAgain()}
          >
            <ReloadIcon /> Export again
          </button>
        </div>
      </div>

      <Problems model={model} exported={formats.length > 0} />

      {byArea(viewers).map(([area, members]) => (
        <section key={area} data-area={area} className="area" aria-labelledby={`viewers-${area}`}>
          <h2 id={`viewers-${area}`}>{area}</h2>
          <ul>
            {members.map((viewer) => (
              <ViewerRow key={viewer.id} viewer={viewer} formats={filesOf(viewer, formats)} />
            ))}
          </ul>
        </section>
      ))}

      <section className="parts quiet" aria-label="Versions">
        {parts.map(({ name, homepage, version, revision }) => (
          <span key={name}>
            <a
              href={revision === undefined ? homepage : `${homepage}/commits/${revision}`}
              target="_blank"
              rel="noreferrer"
            >
              {name}
            </a>{' '}
            {version} {revision !== undefined && <code>{revision.slice(0, 7)}</code>}
          </span>
        ))}
      </section>
    </div>
  );
}

function ViewerRow({ viewer, formats }: { viewer: ViewerState; formats: FormatState[] }) {
  return (
    <li data-status={viewer.status}>
      <Link href={viewerAddress(viewer.id)} className="row-main">
        <span className="row-title">{viewer.title}</span>
        <span className="row-summary">{viewer.summary}</span>
      </Link>
      <span className="row-formats">
        {formats.map((format) => (
          <Link key={format.id} href={filesAddress(format.id)}>
            {format.name} <span className="quiet">{count(format.files.length, 'file')}</span>
          </Link>
        ))}
      </span>
      <span className="status">{STATUS[viewer.status]}</span>
    </li>
  );
}

function Problems({ model, exported }: { model: ModelState; exported: boolean }) {
  if (model.problemCount === 0) return null;
  const more = model.problemCount - model.problems.length;
  return (
    <section className="problems" aria-labelledby="problems" data-status={model.status}>
      <h2 id="problems">
        {model.status === 'missing'
          ? 'There is no model yet'
          : model.status === 'invalid'
            ? 'The model has errors'
            : `The model is valid, with ${count(model.problemCount, 'warning')}`}
      </h2>
      {model.status !== 'valid' && (
        <p>
          {exported
            ? 'The viewers keep showing the last valid model. They follow as soon as the errors are gone.'
            : 'The viewers open as soon as there is a valid model.'}
        </p>
      )}
      <ol>
        {model.problems.map((problem, index) => (
          <li key={index} data-severity={problem.severity}>
            {problem.location !== undefined && <code>{problem.location}</code>}
            <span>{problem.message}</span>
            <span className="quiet">{problem.code}</span>
          </li>
        ))}
      </ol>
      {more > 0 && <p className="quiet">and {count(more, 'more problem')}</p>}
    </section>
  );
}
