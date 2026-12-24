// Builds the demo: Prism with its examples as a directory of files, for a web server that runs nothing,
// such as GitHub Pages. Everything in it comes from a Prism that runs with Docker Compose:
//
//   npm run demo -- <directory>
//
// Each example has its state, its exports, its sites and what the services answered in models/<id>/.
// What is the same for all of them, the portal and the pages of the services, is there once.

import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify, styleText } from 'node:util';
import type { PrismState, ViewerState } from '../../packages/server/src/state.ts';
import { change, SERVICES, type Service } from './services.ts';

const run = promisify(execFile);
const REPOSITORY = resolve(import.meta.dirname, '../..');
const PRISM = process.env['PRISM_URL'] ?? 'http://localhost:8080';
/** How long an example may take until every viewer shows it. */
const PATIENCE = 180_000;

const compose = (...args: string[]) =>
  run('docker', ['compose', ...args], { cwd: REPOSITORY, maxBuffer: 1e8 });
const say = (text: string): void => console.log(styleText('dim', text));

async function build(output: string): Promise<void> {
  // What an earlier demo left would stay in this one.
  if ((await readdir(output).catch(() => [])).length > 0) throw new Error(`${output} is not empty`);
  await mkdir(output, { recursive: true });
  await cp(join(REPOSITORY, 'packages/portal/dist-demo'), output, { recursive: true });
  await cp(join(REPOSITORY, 'LICENSE'), join(output, 'LICENSE'));
  await cp(join(import.meta.dirname, 'NOTICE'), join(output, 'NOTICE'));
  // GitHub Pages would leave out the files that start with "_".
  await writeFile(join(output, '.nojekyll'), '');

  const { models } = await stateOf();
  // What the services keep of it could get into the demo.
  if (models.some(({ example }) => !example))
    throw new Error('Prism has a model of its own. Start it without OECM_MODEL_DIR');
  const examples = models;
  const shown = [];
  for (const { id, name } of examples) {
    const model = id.replace(/^example-/, '');
    say(`${name}: waiting until every viewer shows it`);
    // Prism takes this only from its own pages, so that no other website can ask for it.
    const asked = await fetch(`${PRISM}/api/model?id=${id}`, {
      method: 'POST',
      headers: { origin: new URL(PRISM).origin },
    });
    if (!asked.ok) throw new Error(`${name}: ${await asked.text()}`);
    await save(model, await settled(id), join(output, 'models', model));
    shown.push({ id: model, name, example: true });
  }
  await writeFile(join(output, 'models/index.json'), JSON.stringify(shown));

  say('The pages of the services');
  const { viewers } = await stateOf();
  for (const [id, service] of Object.entries(SERVICES)) {
    const directory = join(output, 'viewers', id);
    await mkdir(directory);
    await service.pages({
      address: addressOf(viewers.find((viewer) => viewer.id === id)!),
      directory,
      copy: (path, to) => copy(id, path, to),
    });
  }
}

async function stateOf(): Promise<PrismState> {
  return (await (await fetch(`${PRISM}/api/state`)).json()) as PrismState;
}

/** Waits until every viewer shows a model. The demo has all of them, so none may be missing. */
async function settled(id: string): Promise<PrismState> {
  const end = Date.now() + PATIENCE;
  for (;;) {
    const state = await stateOf();
    const bad = state.viewers.filter(({ status }) => ['failed', 'offline'].includes(status));
    const pending = state.viewers.filter(({ status }) => ['waiting', 'updating'].includes(status));
    if (state.shown === id && !state.busy && pending.length + bad.length === 0) return state;
    if (Date.now() > end)
      throw new Error(
        `Not ready: ${[...bad, ...pending].map((viewer) => `${viewer.title} (${viewer.status})`).join(', ')}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** Writes all that the demo has of a model. */
async function save(model: string, state: PrismState, directory: string): Promise<void> {
  const { viewers, formats } = state;
  const work = await mkdtemp(join(tmpdir(), 'prism-demo-'));
  try {
    await copy('prism', '/exports', work);
    const exports = join(work, 'exports');
    for (const { id, files } of formats)
      for (const { path } of files)
        await cp(join(exports, id, path), join(directory, 'exports', id, path));

    const sites = await readdir(join(exports, '.prism/sites'));
    const site = (id: string): string => join(directory, 'viewers', id);
    for (const { id, kind } of viewers) {
      const service: Service | undefined = SERVICES[id];
      if (kind === 'site') {
        // It has a number, which counts how often it was built.
        const name = sites.find((name) => new RegExp(`^${id}-\\d+$`).test(name))!;
        await cp(join(exports, '.prism/sites', name), site(id), { recursive: true });
      } else if (id === 'structurizr') await saveStructurizr(site(id));
      else if (kind === 'service') {
        if (service === undefined) throw new Error(`The demo does not know ${id}`);
        say(`${state.model.name}: ${id}`);
        const answers = await service.record(addressOf(viewers.find((v) => v.id === id)!));
        await write(join(directory, 'answers', `${id}.json`), JSON.stringify(answers));
      }
    }
    // DomainMap has LikeC4 in a directory of its own, where the server of Prism puts it, and looks up
    // there which views it has.
    const inside = join(site('domain-map'), 'likec4');
    await cp(join(site('likec4'), 'views.json'), join(inside, 'views.json'));
    await write(
      join(inside, 'index.html'),
      `<!doctype html><title>LikeC4</title><script>location.replace('../../likec4/' + location.search + location.hash);</script>\n`,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  const demo: PrismState = {
    ...state,
    shown: model,
    models: [],
    viewers: viewers.map((viewer) => demoViewer(viewer, model)),
  };
  await write(join(directory, 'state.json'), JSON.stringify(demo));
}

/** The viewer as the demo has it: a service is a site like the others there. */
function demoViewer(viewer: ViewerState, model: string): ViewerState {
  const { id, kind, entries } = viewer;
  const place = (path: string): string => {
    if (kind === 'files') return `models/${model}${path}`;
    if (kind === 'site') return `models/${model}${path}`;
    if (id === 'structurizr') return `models/${model}/viewers/${id}/`;
    // The pages have their addresses in the fragment.
    return `viewers/${id}/?model=${model}#${path.replace(/^\/#/, '')}`;
  };
  return {
    ...viewer,
    kind: kind === 'files' ? 'files' : 'site',
    address: `viewers/${id}/`,
    follows: 'reload',
    entries: entries.map((entry) => ({ ...entry, path: place(entry.path) })),
  };
}

/** Structurizr writes a site of a workspace itself. */
async function saveStructurizr(directory: string): Promise<void> {
  const workspace = '/usr/local/structurizr/workspace.dsl';
  const site = '/tmp/prism-demo';
  const program = ['java', '-jar', '/usr/local/structurizr.war', 'export'];
  const options = ['-workspace', workspace, '-format', 'static', '-output', site];
  await compose('exec', '-T', 'structurizr', ...program, ...options);
  await mkdir(dirname(directory), { recursive: true });
  await copy('structurizr', site, directory);
  // It would explain itself before anything can be seen.
  await change(join(directory, 'index.html'), [
    [/document\.cookie\.indexOf\(INTRODUCTION_MODAL_COOKIE_NAME \+ '=false'\) > -1/, 'true'],
  ]);
}

/** Copies a directory out of the container of a service. */
async function copy(service: string, path: string, to: string): Promise<void> {
  await compose('cp', `${service}:${path}`, to);
}

function addressOf({ address }: ViewerState): string {
  return address.startsWith(':') ? `http://${new URL(PRISM).hostname}${address}` : address;
}

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const [output] = process.argv.slice(2);
if (output === undefined) {
  console.error('Usage: npm run demo -- <directory>');
  process.exitCode = 2;
} else {
  const started = Date.now();
  await build(resolve(output));
  console.log(`${output} is ready, after ${Math.round((Date.now() - started) / 1000)} s`);
}
