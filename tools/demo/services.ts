// The viewers with a server of their own, in the demo, which has none: their pages are those of the
// running service, changed to work below any path, and a script in them (pages/) answers their requests
// from what the service answered here.

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Service {
  /** Asks the service, which shows one model, for all that its pages may ask for. */
  record(address: string): Promise<unknown>;
  /** Writes the pages of the service. */
  pages(place: Place): Promise<void>;
}

interface Place {
  address: string;
  /** Where the pages go; it is there already, and empty. */
  directory: string;
  /** Copies a directory out of the container of the service. */
  copy(path: string, to: string): Promise<void>;
}

export const SERVICES: Readonly<Record<string, Service>> = {
  archipulse: {
    async record(address) {
      const { answers, keep } = recorder(`${address}/api/v1`);
      await keep(['auth', 'me']);
      await keep(['auth', 'config']);
      const [workspace] = await keep<Array<{ id: string }>>(['workspaces']);
      const at = ['workspaces', workspace!.id];
      await keep(at);
      for (const part of ['members', 'events', 'snapshots', 'saved-views'])
        await keep([...at, part]);
      for (const part of ['elements', 'relationships'])
        await keep([...at, part], { page: '1', limit: '500' });
      for (const view of [
        'application-catalogue/entries',
        'application-dependency/graph',
        'application-landscape/map',
        'capability-landscape/map',
        'capability-tree/tree',
        'element-catalogue',
        'process-application/matrix',
        'technology-catalogue/entries',
        'technology-stack/matrix',
      ])
        await keep([...at, 'views', ...view.split('/')]);

      const dashboard = [...at, 'views', 'application-dashboard', 'stats'];
      const { apps, capabilities } = await keep<{
        apps: Array<{ id: string }>;
        capabilities: string[] | null;
      }>(dashboard);
      for (const { id } of apps) await keep([...at, 'elements', id, 'app-detail']);
      for (const capability of capabilities ?? []) await keep(dashboard, { capability });

      interface Folder {
        folders: Folder[] | null;
        diagrams: Array<{ id: string }> | null;
      }
      const keepDiagrams = async ({ folders, diagrams }: Folder): Promise<void> => {
        for (const { id } of diagrams ?? []) await keep([...at, 'diagrams', id, 'render']);
        for (const folder of folders ?? []) await keepDiagrams(folder);
      };
      await keepDiagrams(await keep<Folder>([...at, 'diagram-tree']));
      return answers;
    },
    async pages({ address, directory }) {
      const page = await textOf(`${address}/`);
      await mkdir(join(directory, 'assets'));
      for (const path of new Set(page.match(/assets\/[\w.-]+/g)))
        await writeFile(join(directory, path), await textOf(`${address}/${path}`));
      await writePage(directory, page, 'archipulse');
    },
  },

  marquez: {
    async record(address) {
      const { answers, keep, get } = recorder(`${address}/api/v1`);
      const lists: Record<string, { name: string; items: unknown[] }> = {
        // Prism sends the lineage of the model without runs, and Marquez keeps no events of it.
        '/events/lineage': { name: 'events', items: [] },
      };
      const keepList = async <Item>(path: string[], name: string): Promise<Item[]> => {
        const items = (await get<Record<string, Item[]>>(path, { limit: '10000', offset: '0' }))[
          name
        ]!;
        lists[keyOf(path)] = { name, items };
        return items;
      };
      const lineage: Record<string, unknown[]> = {};
      const found = [];
      await keep(['tags']);
      await keepList(['jobs'], 'jobs');
      // Those of the models that were shown before are still there, only hidden.
      const known = await get<{ namespaces: Array<{ name: string; isHidden: boolean }> }>([
        'namespaces',
      ]);
      const namespaces = known.namespaces.filter(({ isHidden }) => !isHidden);
      answers['/namespaces'] = { namespaces };
      for (const { name: namespace } of namespaces)
        for (const [type, list, past] of [
          ['job', 'jobs', 'runs'],
          ['dataset', 'datasets', 'versions'],
        ] as const) {
          const at = ['namespaces', namespace, list];
          for (const { name } of await keepList<{ name: string }>(at, list)) {
            const { updatedAt } = await keep<{ updatedAt: string }>([...at, name]);
            await keepList([...at, name, past], past);
            const nodeId = `${type}:${namespace}:${name}`;
            found.push({ type: type.toUpperCase(), name, updatedAt, namespace, nodeId });
            // Deeper and deeper, until it is all there.
            const depths: unknown[] = (lineage[nodeId] = []);
            for (let depth = 1; ; depth++) {
              const graph = await get(['lineage'], { nodeId, depth: String(depth) });
              if (JSON.stringify(graph) === JSON.stringify(depths.at(-1))) break;
              depths.push(graph);
            }
          }
        }
      const stats: Record<string, Record<string, unknown>> = {};
      for (const asset of ['jobs', 'datasets', 'sources', 'lineage-events'])
        for (const period of ['DAY', 'WEEK'])
          (stats[`/stats/${asset}`] ??= {})[period] = await get(['stats', asset], {
            period,
            timezone: 'UTC',
          });
      return { answers, lists, lineage, found, stats };
    },
    async pages({ directory, copy }) {
      await copy('/usr/src/app/dist/.', directory);
      await removeMaps(directory);
      await change(join(directory, 'bundle.js'), [
        // Its addresses are paths, for which there would have to be a server.
        [
          /createBrowserHistory:\(\)=>\w+,createHashHistory:\(\)=>(\w+)/,
          'createBrowserHistory:()=>$1',
        ],
        // What draws the lineage, and its pictures, are next to it.
        [/"\/elk-worker\.min\.js"/, '"elk-worker.min.js"'],
        [/(\w)\.p="\/"/, '$1.p=""'],
      ]);
      const page = await readFile(join(directory, 'index.html'), 'utf8');
      await writePage(directory, replaced(page, /<base href="\/"\/>/, ''), 'marquez');
    },
  },

  backstage: {
    async record(address) {
      const session = await signIn(address);
      const { get } = recorder(`${address}/api`, {
        authorization: `Bearer ${session.backstageIdentity.token}`,
      });
      return {
        entities: await get(['catalog', 'entities']),
        // The page reads who is signed in from the token. Without its signature it opens nothing. The
        // page asks for another one when it has expired.
        session: {
          ...session,
          backstageIdentity: {
            ...session.backstageIdentity,
            token: replaced(session.backstageIdentity.token, /[^.]+$/, 'demo'),
            expiresInSeconds: 1e8,
          },
        },
      };
    },
    async pages({ address, directory, copy }) {
      await copy('/app/packages/app/dist/.', directory);
      await removeMaps(directory);
      // As it is served, with the settings of Prism in it.
      const page = await textOf(`${address}/`);
      const nowhere = 'https://backstage.example.com';
      const files = await readdir(join(directory, 'static'));
      const file = (name: RegExp): string =>
        join(directory, 'static', files.find((file) => name.test(file)) ?? String(name));
      await change(file(/^runtime\..*\.js$/), [[/(\w)\.p="\/"/, '$1.p=""']]);
      await change(file(/^module-remix-run\..*\.js$/), [
        [BROWSER_HISTORY, 'function $1(e){return $3(e)}function $3(e){'],
      ]);
      await writePage(
        directory,
        replaced(page, /(name="backstage-public-path" content=)"\/"/, '$1""')
          .replaceAll(address, nowhere)
          .replaceAll(/(href|src)="\//g, '$1="'),
        'backstage',
      );
    },
  },
};

/** The functions for addresses in the path and in the fragment, which follow each other. */
const BROWSER_HISTORY =
  /function (\w+)\(e\)\{(return void 0===e&&\(e=\{\}\),\w+\(\(?function\(e,t\)\{let\{pathname:\w,search:\w,hash:\w\}=e\.location;(?:(?!function \w+\(e\)\{).)*)function (\w+)\(e\)\{/s;

/** Asks a service, and keeps the answers by what was asked for. */
function recorder(base: string, headers: Record<string, string> = {}) {
  const answers: Record<string, unknown> = {};
  const get = async <Content>(
    path: string[],
    query: Record<string, string> = {},
  ): Promise<Content> => {
    const search = new URLSearchParams(query);
    const url = `${base}/${path.map(encodeURIComponent).join('/')}${search.size > 0 ? `?${search}` : ''}`;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return (await response.json()) as Content;
  };
  const keep = async <Content>(
    path: string[],
    query: Record<string, string> = {},
  ): Promise<Content> => {
    const search = new URLSearchParams(query);
    const answer = await get<Content>(path, query);
    answers[keyOf(path) + (search.size > 0 ? `?${search}` : '')] = answer;
    return answer;
  };
  return { answers, get, keep };
}

/** What the scripts of the pages see of a path, which they decode. */
const keyOf = (path: string[]): string => `/${path.join('/')}`;

interface Session {
  backstageIdentity: { token: string };
}

async function signIn(address: string): Promise<Session> {
  const response = await fetch(`${address}/api/auth/guest/refresh`, {
    headers: { 'x-requested-with': 'XMLHttpRequest' },
  });
  if (!response.ok) throw new Error(`Backstage lets no guest in: ${response.status}`);
  return (await response.json()) as Session;
}

async function textOf(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

/** Source maps are larger than all the rest. */
async function removeMaps(directory: string): Promise<void> {
  for (const path of await readdir(directory, { recursive: true }))
    if (path.endsWith('.map')) await rm(join(directory, path));
}

/** Writes the first page of a service with the scripts that answer it, before its own. */
async function writePage(directory: string, page: string, service: string): Promise<void> {
  const scripts = ['replay.js', `${service}.js`];
  for (const script of scripts)
    await cp(join(import.meta.dirname, 'pages', script), join(directory, script));
  const tags = scripts.map((script) => `<script src="${script}"></script>`).join('');
  await writeFile(join(directory, 'index.html'), replaced(page, /<head>/, `<head>${tags}`));
}

/** Changes a file, each time in one place. */
export async function change(path: string, changes: Array<[RegExp, string]>): Promise<void> {
  const text = await readFile(path, 'utf8');
  await writeFile(
    path,
    changes.reduce((text, [pattern, by]) => replaced(text, pattern, by), text),
  );
}

/** Changes the one place of a text that a pattern describes; another version may have it no more. */
export function replaced(text: string, pattern: RegExp, by: string): string {
  const { length } = [...text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))];
  if (length !== 1) throw new Error(`${pattern} is there ${length} times, and not once`);
  return text.replace(pattern, by);
}
