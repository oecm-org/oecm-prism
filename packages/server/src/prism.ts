// Keeps the viewers up to date with the model: every change of the model directory leads to an
// export of all formats, and every changed export to the viewers that read it.

import { fork } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from './config.ts';
import { emptyModel, type WorkerReport, type WorkerRequest } from './export-worker.ts';
import { Latest } from './latest.ts';
import { readSources, type Source } from './models.ts';
import { readParts } from './parts.ts';
import { publish } from './publish.ts';
import {
  initialViewers,
  VIEWERS,
  type FileViewer,
  type ServiceViewer,
  type Viewer,
} from './registry.ts';
import { buildSite, SITES } from './sites.ts';
import type { FormatState, ViewerState } from './state.ts';
import { Store } from './store.ts';
import { watch, type Watcher } from './watch.ts';

const HEALTH_INTERVAL = 3000;

export class Prism {
  readonly store: Store;
  readonly #config: Config;
  /** Everything of this server that is not an export, in a directory next to the exports. */
  readonly #work: string;
  readonly #export: Latest<void>;
  readonly #sites = new Map<string, Latest<string>>();
  readonly #siteDirectories = new Map<string, string>();
  #siteCount = 0;
  /** The services that still read a new export. */
  readonly #delays = new Map<string, NodeJS.Timeout>();
  /** What sends their export to the services that read no files. */
  readonly #senders = new Map<string, Latest<string>>();
  /** Whether each service answered the last time. */
  readonly #online = new Map<string, boolean>();
  readonly #stop = new AbortController();
  #sources: Source[] = [];
  /** The model that is to be shown, and the one that the last export was of. */
  #source: Source | undefined;
  #exported: Source | undefined;
  #name = '';
  #watcher: Watcher | undefined;
  #healthTimer: NodeJS.Timeout | undefined;

  constructor(config: Config) {
    this.#config = config;
    this.#work = join(config.exports, '.prism');
    this.store = new Store({
      parts: [],
      models: [],
      shown: '',
      model: emptyModel('waiting'),
      formats: [],
      viewers: initialViewers(config),
      busy: false,
    });
    this.#export = new Latest((_, signal) => this.#runExport(signal));
    for (const id of Object.keys(SITES))
      this.#sites.set(id, new Latest((revision, signal) => this.#runSite(id, revision, signal)));
    for (const viewer of VIEWERS)
      if (viewer.kind === 'service' && typeof viewer.opens !== 'string')
        this.#senders.set(
          viewer.id,
          new Latest((revision, signal) => this.#send(viewer, revision, signal)),
        );
  }

  async start(): Promise<void> {
    this.#sources = await readSources(this.#config);
    this.store.update({
      parts: await readParts(this.#config),
      models: this.#sources.map(({ id, name, example }) => ({ id, name, example })),
    });
    await rm(join(this.#work, 'sites'), { recursive: true, force: true });
    this.show(this.#sources[0]!.id);
    void this.#checkHealth();
  }

  /** Changes to another model; false when there is none with that id. */
  show(id: string): boolean {
    const source = this.#sources.find((candidate) => candidate.id === id);
    if (source === undefined) return false;
    if (source === this.#source) return true;
    this.#source = source;
    this.store.update({ shown: id, model: emptyModel('waiting') });
    this.#watcher?.stop();
    this.#watcher = watch(source.directory, this.#config.pollInterval, () => this.export());
    return true;
  }

  stop(): void {
    this.#stop.abort();
    this.#watcher?.stop();
    clearTimeout(this.#healthTimer);
    for (const delay of this.#delays.values()) clearTimeout(delay);
    this.#delays.clear();
    this.#export.stop();
    for (const job of [...this.#senders.values(), ...this.#sites.values()]) job.stop();
  }

  /** Exports the model again, whether or not it changed. */
  export(): void {
    this.#export.request();
  }

  /** The directory of the site of a viewer, when it was built. */
  site(id: string): string | undefined {
    return this.#siteDirectories.get(id);
  }

  async #runExport(signal: AbortSignal): Promise<void> {
    const started = performance.now();
    const staging = join(this.#work, 'staging');
    const source = this.#source!;
    if (this.#exported !== undefined && this.#exported !== source) await this.#clear();
    this.#exported = source;
    this.store.update({ busy: true });
    try {
      await rm(staging, { recursive: true, force: true });
      const report = await runWorker(
        {
          model: source.directory,
          modelFile: source.file,
          tools: this.#config.tools,
          staging,
          cache: join(this.#work, 'cache'),
        },
        signal,
      );
      // Another model was chosen meanwhile, and its export comes next.
      if (source !== this.#source) return;
      if (report.formats !== undefined) {
        const formats: FormatState[] = [];
        for (const format of report.formats)
          formats.push(await this.#publish(format, join(staging, format.id)));
        this.store.update({ formats });
        this.#name = report.model.name ?? source.name;
        await this.#updateViewers(formats);
        if (source !== this.#source) return;
      }
      this.store.update({
        model: report.model,
        exportedAt: new Date().toISOString(),
        duration: Math.round(performance.now() - started),
      });
      const { status, name, problemCount } = report.model;
      const what = name === undefined ? 'The model' : `The model "${name}"`;
      const problems = `${problemCount} problem${problemCount === 1 ? '' : 's'}`;
      console.log(`${what} is ${status}, with ${problems}.`);
    } catch (error) {
      if (signal.aborted || source !== this.#source) return;
      console.error(error);
      const message = `The export stopped: ${(error as Error).message}. The log of the server has the details.`;
      this.store.update({
        model: {
          ...emptyModel('invalid'),
          problems: [{ severity: 'error', code: 'export-failed', message }],
          problemCount: 1,
        },
      });
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {});
      this.store.update({ busy: false });
    }
  }

  /** Forgets what the viewers show, which is of another model than the one that comes now. */
  async #clear(): Promise<void> {
    for (const delay of this.#delays.values()) clearTimeout(delay);
    this.#delays.clear();
    this.store.update({
      formats: [],
      viewers: this.store.state.viewers.map(({ message, ...viewer }) => ({
        ...viewer,
        entries: [],
        ...(viewer.status === 'offline' && message !== undefined
          ? { message }
          : { status: 'waiting' }),
        // What a service has read stays there until it reads the new export.
        ...(viewer.kind === 'service' ? {} : { revision: '' }),
      })),
    });
    const sites = [...this.#siteDirectories.values()];
    this.#siteDirectories.clear();
    await Promise.all(sites.map((site) => rm(site, { recursive: true, force: true })));
  }

  /** Publishes the files of one format; when that fails, the files before stay. */
  async #publish(
    { id, name, target, problems, failed }: NonNullable<WorkerReport['formats']>[number],
    staged: string,
  ): Promise<FormatState> {
    const previous = this.store.state.formats.find((format) => format.id === id);
    const unchanged = {
      files: previous?.files ?? [],
      revision: previous?.revision ?? '',
      updatedAt: previous?.updatedAt ?? new Date().toISOString(),
    };
    const common = { id, name, target };
    if (failed) return { ...common, ...unchanged, problems };
    try {
      const published = await publish(
        staged,
        join(this.#config.exports, id),
        join(this.#work, 'records', `${id}.json`),
      );
      const { updatedAt } =
        published.revision === previous?.revision
          ? unchanged
          : { updatedAt: new Date().toISOString() };
      return { ...common, ...published, updatedAt, problems };
    } catch (error) {
      console.error(error);
      const message = `The files could not be written: ${(error as Error).message}`;
      return {
        ...common,
        ...unchanged,
        problems: [{ severity: 'error', code: 'write-failed', message }, ...problems],
      };
    }
  }

  async #updateViewers(formats: FormatState[]): Promise<void> {
    for (const viewer of VIEWERS) {
      const state = this.#viewer(viewer.id);
      if (state === undefined) continue;
      const read = formats.filter(({ id }) => viewer.formats.includes(id));
      const revision = revisionOf(read);
      const empty = read.every(({ files }) => files.length === 0);
      if (viewer.kind === 'files') {
        const files = read.flatMap(({ id, files }) => files.map(({ path }) => ({ id, path })));
        const shown = await Promise.all(files.map((file) => this.#shows(viewer, file)));
        const entries = files
          .filter((_, index) => shown[index])
          .map(({ id, path }) => ({
            label: id === 'documents' ? `${path} (document)` : path,
            path: exportPath(id, path),
          }));
        const status = entries.length === 0 ? 'empty' : 'ready';
        this.#change(viewer.id, { status, entries, revision });
      } else if (viewer.kind === 'site') {
        // Only a change of the normalized model leads to a new site, or an attempt that failed.
        if (state.revision !== revision || state.status === 'failed')
          this.#sites.get(viewer.id)!.request(revision);
      } else if (typeof viewer.opens !== 'string') {
        if (state.revision !== revision || ['waiting', 'failed'].includes(state.status))
          this.#senders.get(viewer.id)!.request(revision);
      } else {
        const entries = empty ? [] : [{ label: viewer.title, path: viewer.opens }];
        const ready = { revision, ...this.#serviceStatus(viewer, empty) };
        clearTimeout(this.#delays.get(viewer.id));
        this.#delays.delete(viewer.id);
        const changed =
          state.revision !== '' && (state.revision !== revision || state.status === 'waiting');
        if (viewer.delay === undefined || !changed || ready.status === 'offline') {
          this.#change(viewer.id, { ...ready, entries });
          continue;
        }
        this.#change(viewer.id, { status: 'updating', entries });
        const delay = setTimeout(async () => {
          await viewer
            .settle?.(this.#config[viewer.config]!.url)
            .catch((error: Error) => console.error(`${viewer.title}: ${error.message}`));
          // Another export came meanwhile, and has a delay of its own.
          if (this.#delays.get(viewer.id) !== delay) return;
          this.#change(viewer.id, { revision, ...this.#serviceStatus(viewer, empty) });
        }, viewer.delay);
        this.#delays.set(viewer.id, delay);
      }
    }
  }

  async #shows(viewer: FileViewer, { id, path }: { id: string; path: string }): Promise<boolean> {
    if (!viewer.opens(path)) return false;
    if (viewer.shows === undefined) return true;
    return viewer.shows(await readFile(join(this.#config.exports, id, path), 'utf8'));
  }

  async #runSite(id: string, revision: string, signal: AbortSignal): Promise<void> {
    const source = this.#exported;
    const previous = this.site(id);
    this.#change(id, { status: previous === undefined ? 'waiting' : 'updating' });
    // A directory of its own each time, since the one before is served until this one is complete.
    const directory = join(this.#work, 'sites', `${id}-${++this.#siteCount}`);
    let message: string | undefined;
    try {
      message = await buildSite(SITES[id]!, this.#config, directory, signal);
    } catch (error) {
      if (signal.aborted || source !== this.#exported) return;
      this.#change(id, { status: 'failed', revision, message: (error as Error).message });
      return;
    }
    const start = (await SITES[id]!.start?.(directory)) ?? '';
    if (source !== this.#exported) return rm(directory, { recursive: true, force: true });
    this.#siteDirectories.set(id, directory);
    this.#change(id, {
      status: this.#sites.get(id)!.waiting ? 'updating' : 'ready',
      revision,
      entries: [{ label: this.#viewer(id)!.title, path: `/viewers/${id}/${start}` }],
      ...(message === undefined ? {} : { message }),
    });
    if (previous !== undefined) await rm(previous, { recursive: true, force: true });
  }

  /** Sends a service its export, and gets to know the pages that show it. */
  async #send(viewer: ServiceViewer, revision: string, signal: AbortSignal): Promise<void> {
    const { id, title, opens } = viewer;
    // Without an answer yet, it is sent as soon as there is one.
    if (typeof opens === 'string' || !this.#online.get(id)) return;
    const source = this.#exported;
    this.#change(id, { status: this.#viewer(id)!.revision === '' ? 'waiting' : 'updating' });
    try {
      const files = this.store.state.formats
        .filter((format) => viewer.formats.includes(format.id))
        .flatMap((format) => format.files.map(({ path }) => join(format.id, path)));
      const contents = await Promise.all(
        files.map((file) => readFile(join(this.#config.exports, file), 'utf8')),
      );
      const entries = await opens({
        config: this.#config,
        model: source!.id,
        name: this.#name,
        contents,
        records: join(this.#work, 'records'),
        signal,
      });
      if (source !== this.#exported) return;
      this.#change(id, { status: entries.length === 0 ? 'empty' : 'ready', entries, revision });
    } catch (error) {
      if (signal.aborted || source !== this.#exported) return;
      const message = `The model could not be sent to ${title}: ${(error as Error).message}`;
      this.#change(id, { status: 'failed', revision, message });
    }
  }

  /** The state of a service that reads its export by itself. */
  #serviceStatus(viewer: ServiceViewer, empty: boolean): Pick<ViewerState, 'status' | 'message'> {
    if (!this.#online.get(viewer.id)) return { status: 'offline', message: viewer.start };
    return { status: empty ? 'empty' : 'ready' };
  }

  async #checkHealth(): Promise<void> {
    const services = VIEWERS.filter((viewer) => viewer.kind === 'service');
    await Promise.all(
      services.map(async (viewer) => {
        const service = this.#config[viewer.config];
        if (service === undefined) return;
        const answers = await Promise.all([
          answersAt(`${service.url}${viewer.health}`),
          'api' in service ? answersAt(`${service.api}/api/v1/namespaces`) : true,
        ]);
        const online = answers.every(Boolean);
        if (this.#online.get(viewer.id) === online || this.#stop.signal.aborted) return;
        this.#online.set(viewer.id, online);
        this.#changeHealth(viewer, online);
      }),
    );
    if (!this.#stop.signal.aborted)
      this.#healthTimer = setTimeout(() => void this.#checkHealth(), HEALTH_INTERVAL);
  }

  #changeHealth(viewer: ServiceViewer, online: boolean): void {
    const formats = this.store.state.formats.filter(({ id }) => viewer.formats.includes(id));
    if (!online) {
      this.#change(viewer.id, { status: 'offline', message: viewer.start });
    } else if (formats.length === 0) {
      this.#change(viewer.id, { status: 'waiting' });
    } else if (typeof viewer.opens !== 'string') {
      // Its database may be a new one, so everything is sent again.
      this.#change(viewer.id, { status: 'waiting' });
      this.#senders.get(viewer.id)!.request(revisionOf(formats));
    } else {
      const empty = formats.every(({ files }) => files.length === 0);
      this.#change(viewer.id, { status: empty ? 'empty' : 'ready' });
    }
  }

  #viewer(id: string): ViewerState | undefined {
    return this.store.state.viewers.find((viewer) => viewer.id === id);
  }

  /** Changes members of a viewer; a message lasts until the next status. */
  #change(id: Viewer['id'], change: Partial<ViewerState>): void {
    this.store.update({
      viewers: this.store.state.viewers.map((viewer) => {
        if (viewer.id !== id) return viewer;
        const { message, ...rest } = viewer;
        const kept = change.status === undefined && message !== undefined ? { message } : {};
        return { ...rest, ...kept, ...change };
      }),
    });
  }
}

const revisionOf = (formats: FormatState[]): string =>
  formats.map(({ revision }) => revision).join('-');

/** Where this server serves an exported file. */
export function exportPath(format: string, path: string): string {
  return `/exports/${format}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function runWorker(request: WorkerRequest, signal: AbortSignal): Promise<WorkerReport> {
  return new Promise((resolve, reject) => {
    const child = fork(join(import.meta.dirname, 'export-worker.ts'), {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      signal,
      killSignal: 'SIGKILL',
    });
    let report: WorkerReport | undefined;
    child.once('message', (message) => (report = message as WorkerReport));
    child.once('error', reject);
    child.once('close', (code, killed) => {
      if (report !== undefined) resolve(report);
      else reject(new Error(`the exporter ended with ${killed ?? `code ${code}`}`));
    });
    child.send(request);
  });
}

async function answersAt(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2500) });
    await response.body?.cancel();
    return response.status < 400;
  } catch {
    return false;
  }
}
