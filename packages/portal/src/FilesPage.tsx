import { useEffect, useState } from 'react';
import { CopyIcon, DownloadIcon } from './icons.tsx';
import { count, size, type FormatState } from './prism.ts';
import { filesAddress, Link } from './router.tsx';

/** Longer files are cut in the page, which would become slow; the download has all of it. */
const MAX_SHOWN = 400_000;

/** Programs that open the formats that no viewer of the menu shows. */
const PROGRAMS: Readonly<Record<string, { name: string; url: string; how: string }>> = {
  archimate: {
    name: 'Archi',
    url: 'https://www.archimatetool.com',
    how: 'File › Import › Open Exchange XML Model',
  },
  calm: {
    name: 'the CALM tools',
    url: 'https://calm.finos.org',
    how: 'validate and document it with the calm command',
  },
  dbml: { name: 'dbdiagram.io', url: 'https://dbdiagram.io', how: 'paste it into the editor' },
  prov: {
    name: 'the PROV tools',
    url: 'https://openprovenance.org',
    how: 'translate or draw it with ProvToolbox',
  },
  skos: {
    name: 'Protégé',
    url: 'https://protege.stanford.edu',
    how: 'or publish the vocabulary with Skosmos',
  },
};

interface Props {
  formats: FormatState[];
  format: string | undefined;
  path: string | undefined;
}

export function FilesPage({ formats, format: id, path }: Props) {
  const filled = formats.filter(({ files }) => files.length > 0);
  const empty = formats.filter(({ files }) => files.length === 0);
  const format = formats.find((candidate) => candidate.id === id) ?? filled[0];
  const file = format?.files.find((candidate) => candidate.path === path) ?? format?.files[0];
  return (
    <div className="files">
      <nav aria-label="Exported files">
        <h1>Exported files</h1>
        {formats.length === 0 && <p className="quiet">Nothing was exported yet.</p>}
        <ul>
          {filled.map((item) => (
            <li key={item.id}>
              <Link
                href={filesAddress(item.id)}
                className="format"
                aria-current={item === format ? 'true' : undefined}
              >
                <span>{item.name}</span>
                <span className="quiet">{item.files.length}</span>
              </Link>
              {item === format && item.files.length > 1 && (
                <ul>
                  {item.files.map((candidate) => (
                    <li key={candidate.path}>
                      <Link
                        href={filesAddress(item.id, candidate.path)}
                        aria-current={candidate === file ? 'page' : undefined}
                        title={candidate.path}
                      >
                        {candidate.path}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        {empty.length > 0 && (
          <p className="quiet">
            Nothing in the model for {empty.map(({ name }) => name).join(', ')}.
          </p>
        )}
      </nav>
      {format !== undefined && (
        <FileView key={`${format.id}/${file?.path}`} format={format} path={file?.path} />
      )}
    </div>
  );
}

function FileView({ format, path }: { format: FormatState; path: string | undefined }) {
  const [text, setText] = useState<string>();
  const [copied, setCopied] = useState(false);
  const url =
    path === undefined
      ? undefined
      : `/exports/${format.id}/${path.split('/').map(encodeURIComponent).join('/')}`;
  useEffect(() => {
    if (url === undefined) return;
    const abort = new AbortController();
    fetch(url, { signal: abort.signal })
      .then((response) => response.text())
      .then(setText, () => {});
    return () => abort.abort();
  }, [url, format.revision]);

  const program = PROGRAMS[format.id];
  const bytes = format.files.find((file) => file.path === path)?.size ?? 0;
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(text ?? '');
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <section className="file" aria-label={path ?? format.name}>
      <div className="file-head">
        <div>
          <h2>{path ?? format.name}</h2>
          <p className="quiet">
            {format.target}
            {path !== undefined && `, ${size(bytes)}`}
          </p>
          {program !== undefined && (
            <p>
              Opens in{' '}
              <a href={program.url} target="_blank" rel="noreferrer">
                {program.name}
              </a>{' '}
              ({program.how}).
            </p>
          )}
        </div>
        {url !== undefined && (
          <div className="page-actions">
            {/* Browsers offer the clipboard only over HTTPS and on the machine itself. */}
            {window.isSecureContext && (
              <button type="button" className="button" onClick={() => void copy()}>
                <CopyIcon /> {copied ? 'Copied' : 'Copy'}
              </button>
            )}
            <a className="button" href={`${url}?download`}>
              <DownloadIcon /> Download
            </a>
          </div>
        )}
      </div>
      {format.problems.length > 0 && (
        <details className="file-problems">
          <summary>
            {count(format.problems.length, 'note')} about what this format leaves out
          </summary>
          <ul>
            {format.problems.map((problem, index) => (
              <li key={index}>
                {problem.message}{' '}
                {problem.location !== undefined && <code>{problem.location}</code>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {path === undefined ? (
        <p>The model has nothing to export to {format.name}.</p>
      ) : (
        <pre tabIndex={0}>{text?.slice(0, MAX_SHOWN)}</pre>
      )}
      {text !== undefined && text.length > MAX_SHOWN && (
        <p className="quiet">The rest is left out here; the download has all of it.</p>
      )}
    </section>
  );
}
