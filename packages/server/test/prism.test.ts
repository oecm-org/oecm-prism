import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { Config } from '../src/config.ts';
import { createHttpServer } from '../src/http.ts';
import { readParts } from '../src/parts.ts';
import { Prism } from '../src/prism.ts';
import type { PrismState, ViewerState } from '../src/state.ts';
import { listen, testConfig, until, write } from './helpers.ts';

async function start(config: Config): Promise<Prism> {
  const prism = new Prism(config);
  onTestFinished(() => prism.stop());
  await prism.start();
  return prism;
}

const viewer = (state: PrismState, id: string): ViewerState =>
  state.viewers.find((candidate) => candidate.id === id)!;
const model = (value: object): string => JSON.stringify({ oecm: '1.0', ...value });

describe('Prism', () => {
  it('follows the model: missing, valid, changed, invalid and valid again', async () => {
    const config = await testConfig();
    const prism = await start(config);
    const state = () => prism.store.state;
    const missing = await until(state, ({ model }) => model.status === 'missing');
    expect(missing.model.problems[0]!.message).toContain('oecm.yaml, oecm.yml or oecm.json');

    await write(config.model, { 'oecm.json': model({ name: 'First', apis: ['b', 'a'] }) });
    const first = await until(state, (now) => viewer(now, 'likec4').status === 'ready');
    expect(first.model).toMatchObject({ status: 'valid', name: 'First', file: 'oecm.json' });
    expect(viewer(first, 'swagger-ui')).toMatchObject({
      status: 'ready',
      entries: [
        { label: 'a.openapi.yaml', path: '/exports/openapi/a.openapi.yaml' },
        { label: 'b.openapi.yaml', path: '/exports/openapi/b.openapi.yaml' },
      ],
    });
    expect(viewer(first, 'bpmn').status).toBe('empty');
    expect(await readFile(join(prism.site('likec4')!, 'index.html'), 'utf8')).toBe('site of First');

    await write(config.model, { 'oecm.json': model({ name: 'Second', apis: ['a'] }) });
    await until(state, (now) => {
      const site = viewer(now, 'likec4');
      return site.status === 'ready' && site.revision !== viewer(first, 'likec4').revision;
    });
    expect(viewer(state(), 'swagger-ui').entries).toHaveLength(1);
    expect(await readFile(join(prism.site('likec4')!, 'index.html'), 'utf8')).toBe(
      'site of Second',
    );

    await write(config.model, { 'oecm.json': model({}) });
    const invalid = await until(state, ({ model }) => model.status === 'invalid');
    expect(invalid.model.problems).toEqual([
      { severity: 'error', code: 'schema', message: 'name is missing', location: 'oecm.json:1:2' },
    ]);
    expect(viewer(invalid, 'swagger-ui')).toMatchObject({ status: 'ready' });
    expect(await readFile(join(config.exports, 'oecm/oecm.json'), 'utf8')).toContain('Second');

    await write(config.model, { 'oecm.json': model({ name: 'Second', apis: ['a'] }) });
    const again = await until(state, ({ model, busy }) => model.status === 'valid' && !busy);
    expect(viewer(again, 'likec4').status).toBe('ready');
  });

  it('says which versions it runs with, as far as they are known', async () => {
    const config = await testConfig();
    const [prism, tools, domainMap, examples] = await readParts(config);
    expect(prism).toMatchObject({ name: 'oecm-prism', version: expect.stringMatching(/^\d/) });
    expect(tools).toEqual({
      name: 'oecm-tools',
      homepage: 'https://github.com/oecm-org/oecm-tools',
      version: '1.2.3',
      revision: '0123abcd'.repeat(5),
    });
    expect(domainMap).toMatchObject({ version: undefined, revision: undefined });
    expect(examples).toMatchObject({ name: 'oecm-examples', version: undefined });
    expect((await start(config)).store.state.parts).toEqual([prism, tools, domainMap, examples]);

    // After "git gc" a branch is in one file with the others, and a checked out tag is a commit.
    const commit = 'ab'.repeat(20);
    await write(config.domainMap, {
      '.git/HEAD': 'ref: refs/heads/main\n',
      '.git/packed-refs': `# pack-refs with: peeled\n${'cd'.repeat(20)} refs/heads/not/main\n${commit} refs/heads/main\n`,
    });
    expect((await readParts(config))[2]!.revision).toBe(commit);
    await write(config.domainMap, { '.git/HEAD': `${'ef'.repeat(20)}\n` });
    expect((await readParts(config))[2]!.revision).toBe('ef'.repeat(20));
  });

  it('keeps the viewers apart when an exporter or a site fails', async () => {
    const config = await testConfig();
    await write(config.model, { 'oecm.json': model({ name: 'Good', apis: ['a'] }) });
    const prism = await start(config);
    const state = () => prism.store.state;
    await until(state, (now) => viewer(now, 'domain-map').status === 'ready');

    await write(config.model, {
      'oecm.json': model({ name: 'Unreadable', apis: ['a', 'b'], broken: true }),
    });
    const failed = await until(state, (now) => viewer(now, 'domain-map').status === 'failed');
    expect(viewer(failed, 'domain-map')).toMatchObject({
      message: 'This version is not supported',
      entries: [{ path: '/viewers/domain-map/' }],
    });
    expect(await readFile(join(prism.site('domain-map')!, 'index.html'), 'utf8')).toBe(
      'site of Good',
    );
    expect(viewer(failed, 'swagger-ui').entries).toHaveLength(2);
    expect(failed.formats.find(({ id }) => id === 'sql')).toMatchObject({
      files: [{ path: 'a.sql' }],
      problems: [{ code: 'export-failed', message: 'no such type' }],
    });
  });

  it('shows an example instead of the model, and nothing of the one before', async () => {
    const config = await testConfig();
    await write(config.model, { 'oecm.json': model({ name: 'Mine', apis: ['a'] }) });
    await write(config.examples, {
      'models/shop/oecm.yaml': model({ name: 'Shop', apis: ['orders', 'stock'] }),
      'models/bank/oecm.yaml': model({ name: 'Unreadable' }),
      'models/README.md': 'not a model',
    });
    const prism = await start(config);
    const state = () => prism.store.state;
    const settled = (name: string) =>
      until(
        state,
        ({ model, busy, viewers }) =>
          model.name === name &&
          !busy &&
          viewers.every(({ status }) => !['waiting', 'updating'].includes(status)),
      );
    const mine = await settled('Mine');
    expect(mine.shown).toBe('own');
    expect(mine.models.map(({ id }) => id)).toEqual(['own', 'example-bank', 'example-shop']);

    expect(prism.show('example-shop')).toBe(true);
    expect(state()).toMatchObject({ shown: 'example-shop', model: { status: 'waiting' } });
    const shop = await settled('Shop');
    expect(viewer(shop, 'swagger-ui').entries).toHaveLength(2);
    expect(await readFile(join(prism.site('likec4')!, 'index.html'), 'utf8')).toBe('site of Shop');

    // A viewer that cannot open it has nothing to show, rather than the example before it.
    prism.show('example-bank');
    const bank = await settled('Unreadable');
    expect(viewer(bank, 'domain-map')).toMatchObject({ status: 'failed', entries: [] });
    expect(prism.site('domain-map')).toBeUndefined();

    // Chosen one after the other, only the last one counts.
    prism.show('example-shop');
    prism.show('own');
    await settled('Mine');
    await write(config.model, { 'oecm.json': model({}) });
    await until(state, ({ model }) => model.status === 'invalid');
    expect(viewer(state(), 'swagger-ui')).toMatchObject({ status: 'ready' });
    prism.show('example-shop');
    await settled('Shop');
    prism.show('own');
    const invalid = await until(state, ({ model }) => model.status === 'invalid');
    expect(invalid.formats).toEqual([]);
    expect(viewer(invalid, 'swagger-ui')).toMatchObject({ status: 'waiting', entries: [] });
    expect(prism.show('example-other')).toBe(false);
  });

  it('shows an example when there is no model', async () => {
    const config = { ...(await testConfig()), hasModel: false };
    await write(config.examples, { 'models/shop/oecm.yaml': model({ name: 'Shop' }) });
    const prism = await start(config);
    await until(
      () => prism.store.state,
      (now) => now.model.name === 'Shop',
    );
    expect(prism.store.state).toMatchObject({
      shown: 'example-shop',
      models: [{ id: 'example-shop', example: true }],
    });
  });

  it('offers a viewer only the files in which it has something to show', async () => {
    const config = await testConfig();
    const stores = { empty: 'Project "empty" {\n}\n', orders: 'Table orders {\n  id int\n}\n' };
    await write(config.model, { 'oecm.json': model({ name: 'Stores', stores }) });
    const prism = await start(config);
    const state = () => prism.store.state;
    const ready = await until(state, (now) => viewer(now, 'dbml').status === 'ready');
    expect(viewer(ready, 'dbml').entries).toMatchObject([{ label: 'orders.dbml' }]);

    await write(config.model, {
      'oecm.json': model({ name: 'Stores', stores: { empty: stores.empty } }),
    });
    await until(state, (now) => viewer(now, 'dbml').status === 'empty');
  });

  it('sends the lineage to Marquez when it answers, and again after every change', async () => {
    const calls: string[] = [];
    const events: Array<{ eventTime: string; inputs: unknown }> = [];
    let answers = false;
    const marquez = await listen(
      createServer((request, response) => {
        let body = '';
        request.on('data', (chunk) => (body += chunk));
        request.on('end', () => {
          if (request.method !== 'GET')
            calls.push(`${request.method} ${request.url} ${body && JSON.parse(body).job.name}`);
          if (body) events.push(JSON.parse(body));
          response.writeHead(answers ? 200 : 503).end('{}');
        });
      }),
    );
    const config = await testConfig({
      MARQUEZ_URL: marquez,
      MARQUEZ_API_URL: marquez,
      MARQUEZ_ADDRESS: ':8082',
    });
    await write(config.model, { 'oecm.json': model({ name: 'First', jobs: ['load', 'clean'] }) });
    const prism = await start(config);
    const state = () => prism.store.state;
    await until(state, ({ model }) => model.status === 'valid');
    expect(viewer(state(), 'marquez').status).toBe('offline');
    expect(calls).toEqual([]);

    answers = true;
    const sent = await until(state, (now) => viewer(now, 'marquez').status === 'ready');
    expect(calls).toEqual([
      'DELETE /api/v1/namespaces/oecm-prism ',
      'POST /api/v1/lineage load',
      'POST /api/v1/lineage clean',
    ]);
    expect(viewer(sent, 'marquez')).toMatchObject({
      address: ':8082',
      entries: [
        { path: '/lineage/job/oecm-prism/clean' },
        { path: '/lineage/job/oecm-prism/load' },
      ],
    });
    // Marquez lists one namespace at a time, and the time of an event as that of the last change.
    expect(events[0]!.inputs).toEqual([
      { namespace: 'oecm-prism', name: 'warehouse/items' },
      { namespace: 'oecm-prism', name: 'warehouse/items.stock' },
    ]);
    expect(Date.now() - Date.parse(events[0]!.eventTime)).toBeLessThan(60_000);

    calls.length = 0;
    await write(config.model, { 'oecm.json': model({ name: 'First', jobs: [] }) });
    await until(state, (now) => viewer(now, 'marquez').status === 'empty');
    expect(calls).toEqual(['DELETE /api/v1/namespaces/oecm-prism ']);
  });
});

describe('the HTTP server', () => {
  it('serves the menu, the exports and the sites, and nothing next to them', async () => {
    const config = await testConfig();
    await write(config.portal, {
      'index.html': 'menu',
      'assets/menu.js': 'script',
      'viewers/swagger-ui/index.html': 'swagger',
    });
    await write(config.model, { 'oecm.json': model({ name: 'First', apis: ['<b>'] }) });
    const prism = await start(config);
    await until(
      () => prism.store.state,
      (now) => viewer(now, 'likec4').status === 'ready',
    );
    const url = await listen(createHttpServer(prism, config));
    const get = async (path: string, options?: RequestInit) => {
      const response = await fetch(`${url}${path}`, { redirect: 'manual', ...options });
      return { status: response.status, headers: response.headers, text: await response.text() };
    };

    for (const page of ['/', '/view/likec4', '/files/avro/orders/Order.avsc'])
      expect(await get(page)).toMatchObject({ status: 200, text: 'menu' });
    expect((await get('/assets/menu.js')).headers.get('cache-control')).toContain('immutable');
    expect((await get('/assets/other.js')).status).toBe(404);
    expect((await get('/viewers/swagger-ui')).headers.get('location')).toBe('/viewers/swagger-ui/');
    expect((await get('/viewers/swagger-ui/?file=/exports/a')).text).toBe('swagger');
    expect((await get('/viewers/likec4/')).text).toBe('site of First');
    expect((await get('/viewers/domain-map/likec4/')).text).toBe('site of First');

    const file = await get(`/exports/openapi/${encodeURIComponent('<b>.openapi.yaml')}?download`);
    expect(file.text).toBe('openapi: <b>');
    expect(file.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(file.headers.get('content-disposition')).toContain('%3Cb%3E.openapi.yaml');
    const etag = file.headers.get('etag')!;
    expect(
      (await get('/exports/oecm/oecm.json', { headers: { 'if-none-match': 'x' } })).status,
    ).toBe(200);
    expect(
      (await get('/exports/openapi/%3Cb%3E.openapi.yaml', { headers: { 'if-none-match': etag } }))
        .status,
    ).toBe(304);
    for (const path of [
      '/exports/.prism/records/oecm.json',
      '/exports/oecm/..%2f.prism%2frecords%2foecm.json',
      '/exports/oecm/missing.json',
      '/viewers/likec4/..%2f..%2f..%2foecm%2foecm.json',
      '/viewers/..%2findex.html/',
      '/api/other',
    ])
      expect((await get(path)).status, path).toBe(404);
    expect((await get('/%zz')).status).toBe(400);

    const choose = (id: string, origin: string) =>
      get(`/api/model?id=${id}`, { method: 'POST', headers: { origin } });
    expect((await choose('own', url)).status).toBe(202);
    expect((await choose('other', url)).status).toBe(404);
    expect((await choose('own', 'https://example.com')).status).toBe(403);
    expect((await get('/api/model')).status).toBe(405);
    expect((await get('/', { method: 'DELETE' })).status).toBe(405);
  });

  it('lets no page load from or send to another server', async () => {
    const config = await testConfig({
      STRUCTURIZR_URL: 'http://127.0.0.1:1',
      STRUCTURIZR_ADDRESS: ':8081',
      BACKSTAGE_URL: 'http://127.0.0.1:1',
      BACKSTAGE_ADDRESS: 'https://catalog.example.com/start',
    });
    await write(config.portal, { 'index.html': 'menu', 'viewers/bpmn/index.html': 'bpmn' });
    const prism = await start(config);
    const url = await listen(createHttpServer(prism, config));
    const policy = async (path: string): Promise<string[]> => {
      const { headers } = await fetch(`${url}${path}`);
      return headers.get('content-security-policy')!.split('; ');
    };
    const closed = [
      "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'",
      "form-action 'self'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
    ];
    expect(await policy('/viewers/bpmn/')).toEqual(closed);
    // The portal also shows the pages of the services.
    const { hostname } = new URL(url);
    const frames = `frame-src 'self' http://${hostname}:8081 https://catalog.example.com`;
    expect(await policy('/view/bpmn')).toEqual([closed[0], frames, ...closed.slice(1)]);
  });

  it('tells the state as it changes', async () => {
    const config = await testConfig();
    const prism = await start(config);
    const url = await listen(createHttpServer(prism, config));
    const response = await fetch(`${url}/api/events`);
    const states: PrismState[] = [];
    void (async () => {
      let text = '';
      for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
        const events = (text + chunk).split('\n\n');
        text = events.pop()!;
        for (const event of events)
          if (event.startsWith('data: ')) states.push(JSON.parse(event.slice(6)));
      }
    })().catch(() => {});
    await until(
      () => states.at(-1),
      (state) => state?.model.status === 'missing',
    );
    await write(config.model, { 'oecm.json': model({ name: 'First' }) });
    await until(
      () => states.at(-1),
      (state) => state?.model.name === 'First',
    );
    await until(
      () => states.at(-1),
      (state) => state?.busy === false,
    );
  });

  it('answers only to its own names, and exports again only for its own pages', async () => {
    const config = await testConfig();
    const prism = await start(config);
    await until(
      () => prism.store.state,
      ({ model }) => model.status === 'missing',
    );
    const url = await listen(createHttpServer(prism, config));
    const { port } = new URL(url);
    // fetch does not let a program set the host.
    const { request } = await import('node:http');
    const status = (headers: Record<string, string>, method = 'GET', path = '/api/state') =>
      new Promise<number | undefined>((resolve, reject) => {
        request({ host: '127.0.0.1', port, path, method, headers }, (response) => {
          response.resume();
          resolve(response.statusCode);
        })
          .once('error', reject)
          .end();
      });
    expect(await status({ host: `localhost:${port}` })).toBe(200);
    expect(await status({ host: 'attacker.example.com' })).toBe(403);
    const host = `localhost:${port}`;
    expect(await status({ host }, 'POST', '/api/export')).toBe(403);
    expect(
      await status({ host, origin: 'http://attacker.example.com' }, 'POST', '/api/export'),
    ).toBe(403);
    expect(await status({ host, origin: `http://${host}` }, 'POST', '/api/export')).toBe(202);
  });
});
