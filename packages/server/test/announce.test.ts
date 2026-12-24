import { describe, expect, it } from 'vitest';
import { announce } from '../src/announce.ts';
import { emptyModel } from '../src/export-worker.ts';
import type { FormatState, ViewerState } from '../src/state.ts';
import { Store } from '../src/store.ts';
import { until } from './helpers.ts';

const ADDRESS = 'http://localhost:8080';

const viewers = (statuses: Record<string, ViewerState['status']>): ViewerState[] =>
  Object.entries(statuses).map(([title, status]) => ({
    id: title.toLowerCase(),
    title,
    summary: '',
    area: '',
    homepage: '',
    formats: [],
    kind: 'service',
    status,
    address: ':8081',
    entries: [],
    follows: 'itself',
    revision: '',
  }));

const formats: FormatState[] = [
  { id: 'oecm', name: '', target: '', files: [], problems: [], revision: '', updatedAt: '' },
];

function start(patience?: number) {
  const store = new Store({
    parts: [],
    models: [],
    shown: 'own',
    model: emptyModel('waiting'),
    formats: [],
    viewers: viewers({ DomainMap: 'waiting', Backstage: 'offline' }),
    busy: true,
  });
  const logged: string[] = [];
  announce(store, ADDRESS, {
    log: (line: string) => logged.push(line),
    ...(patience === undefined ? {} : { patience }),
  });
  return { store, logged };
}

const told = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

describe('announce', () => {
  it('says the address at once, and again when every viewer is there', async () => {
    const { store, logged } = start();
    expect(logged).toEqual([`OECM Prism is at ${ADDRESS} and starts its viewers.`]);

    store.update({ busy: false, model: emptyModel('valid'), formats });
    await told();
    store.update({ viewers: viewers({ DomainMap: 'ready', Backstage: 'offline' }) });
    await told();
    expect(logged).toHaveLength(1);

    store.update({ viewers: viewers({ DomainMap: 'ready', Backstage: 'ready' }) });
    await told();
    expect(logged.slice(1)).toEqual([
      `
=============================

  OECM Prism is ready

      http://localhost:8080

=============================
`,
    ]);

    store.update({ viewers: viewers({ DomainMap: 'updating', Backstage: 'ready' }) });
    await told();
    store.update({ viewers: viewers({ DomainMap: 'ready', Backstage: 'ready' }) });
    await told();
    expect(logged).toHaveLength(2);
  });

  it('does not wait forever for a service, and names it', async () => {
    const { store, logged } = start(50);
    store.update({
      busy: false,
      model: emptyModel('valid'),
      formats,
      viewers: viewers({ DomainMap: 'failed', Backstage: 'offline', Marquez: 'offline' }),
    });
    await until(
      () => logged.length,
      (count) => count === 2,
    );
    expect(logged[1]).toContain(ADDRESS);
    expect(logged[1]).toContain('No answer from Backstage, Marquez.');
  });

  it('says so without a valid model, which no viewer can show', async () => {
    const { store, logged } = start();
    store.update({ busy: false, model: emptyModel('missing') });
    await told();
    expect(logged[1]).toContain('OECM Prism is running, but has no valid model yet');
    expect(logged[1]).toContain(ADDRESS);
  });
});
