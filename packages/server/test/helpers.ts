import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { onTestFinished } from 'vitest';
import { readConfig, type Config } from '../src/config.ts';

/** A directory that is removed when the test ends. */
export async function temporary(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'oecm-prism-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  return directory;
}

export async function write(directory: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  }
}

/**
 * Stands in for the checkout of oecm-tools: a model is valid when it has a name, and it is exported
 * as itself, as an OpenAPI file for each interface, as lineage, as a DBML file for each store, and as
 * the ArchiMate elements that it lists.
 * export-worker.test.ts runs the real one.
 */
export async function fakeTools(directory: string): Promise<string> {
  await write(directory, {
    'packages/core/src/index.ts': `
      import { readFile } from 'node:fs/promises';
      export async function loadModel(entry) {
        const value = JSON.parse(await readFile(new URL(entry), 'utf8'));
        const diagnostics = value.name ? [] : [{
          code: 'schema', severity: 'error', message: 'name is missing',
          location: { uri: entry, line: 1, column: 2 },
        }];
        return {
          valid: diagnostics.length === 0, diagnostics, documents: [entry], entities: new Map(),
          models: [{ path: '', value }], normalized: value,
        };
      }`,
    'packages/export/src/index.ts': `
      const format = (id, files) => ({
        id, name: id, target: id + ' 1', export: (model) => ({ files: files(model.normalized), diagnostics: [] }),
      });
      export const EXPORTERS = {
        oecm: format('oecm', (value) => [{ path: 'oecm.json', content: JSON.stringify(value) }]),
        openapi: format('openapi', ({ apis = [] }) =>
          apis.map((name) => ({ path: name + '.openapi.yaml', content: 'openapi: ' + name }))),
        openlineage: format('openlineage', ({ jobs = [] }) =>
          [{ path: 'openlineage.json', content: JSON.stringify(jobs.map((name) => ({
            eventTime: '1970-01-01T00:00:00Z',
            job: { namespace: 'default', name },
            inputs: [{ namespace: 'warehouse', name: 'warehouse/items' }, { namespace: 'warehouse/items', name: 'stock' }],
          }))) }]),
        archimate: format('archimate', ({ elements = [] }) =>
          [{ path: 'model.xml', content: elements.map((name) => '<element name="' + name + '"/>').join('') }]),
        dbml: format('dbml', ({ stores = {} }) =>
          Object.entries(stores).map(([name, content]) => ({ path: name + '.dbml', content }))),
        sql: format('sql', ({ broken }) => {
          if (broken) throw new Error('no such type');
          return [{ path: 'a.sql', content: 'select 1' }];
        }),
      };`,
    'package.json': '{"type":"module","version":"1.2.3"}',
    '.git/HEAD': 'ref: refs/heads/feat/new\n',
    '.git/refs/heads/feat/new': `${'0123abcd'.repeat(5)}\n`,
    'packages/core/package.json': '{"type":"module"}',
    'packages/export/package.json': '{"type":"module"}',
  });
  return directory;
}

/** Stands in for the checkout of domain-map: a site is one page with the name of the model. */
export async function fakeDomainMap(directory: string): Promise<string> {
  const site = (model: string, output: string): string => `
    import { readFileSync, writeFileSync } from 'node:fs';
    const { name } = JSON.parse(readFileSync(${model}, 'utf8'));
    if (name === 'Unreadable') { console.error('This version is not supported'); process.exit(1); }
    writeFileSync(${output} + '/index.html', 'site of ' + name);`;
  await write(directory, {
    'packages/cli/src/main.ts': site('process.argv[3]', 'process.argv[5]'),
    'tools/likec4/build.ts': site('process.argv[2]', 'process.argv[4]'),
    'package.json': '{"type":"module"}',
  });
  return directory;
}

export async function testConfig(env: Record<string, string> = {}): Promise<Config> {
  const directory = await temporary();
  await mkdir(join(directory, 'model'));
  return readConfig({
    PRISM_PORT: '0',
    PRISM_POLL_INTERVAL: '100',
    OECM_MODEL_DIR: join(directory, 'model'),
    PRISM_EXPORTS_DIR: join(directory, 'exports'),
    OECM_TOOLS_DIR: await fakeTools(join(directory, 'tools')),
    DOMAIN_MAP_DIR: await fakeDomainMap(join(directory, 'domain-map')),
    OECM_EXAMPLES_DIR: join(directory, 'examples'),
    PRISM_PORTAL_DIR: join(directory, 'portal'),
    ...env,
  });
}

/** Waits until something is true, and fails with the last value otherwise. */
export async function until<Value>(
  read: () => Value,
  is: (value: Value) => boolean,
  timeout = 10_000,
): Promise<Value> {
  const end = Date.now() + timeout;
  for (;;) {
    const value = read();
    if (is(value)) return value;
    if (Date.now() > end) throw new Error(`Still not true: ${JSON.stringify(value, null, 1)}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Starts a server for the length of the test, and says where it is. */
export async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
