import { describe, expect, it } from 'vitest';
import { replaced } from '../services.ts';
import { openPage } from './pages.ts';

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

describe('the answers of ArchiPulse', () => {
  it('are those that were recorded, and nothing changes them', async () => {
    const ask = await openPage('archipulse', {
      '/workspaces/a b': { name: 'Wallet' },
      '/stats': { all: true },
      '/stats?capability=Pay': { all: false },
    });
    expect(await ask('/api/v1/workspaces/a%20b')).toEqual({
      status: 200,
      body: { name: 'Wallet' },
    });
    expect((await ask('/api/v1/stats?capability=Pay')).body).toEqual({ all: false });
    expect((await ask('/api/v1/stats')).body).toEqual({ all: true });
    expect((await ask('/api/v1/workspaces/c')).status).toBe(404);
    expect((await ask('/api/v1/workspaces', post({ name: 'New' }))).status).toBe(403);
  });
});

describe('the answers of Marquez', () => {
  const recorded = {
    answers: { '/tags': { tags: [] } },
    lists: { '/jobs': { name: 'jobs', items: ['a', 'b', 'c', 'd'] } },
    lineage: { 'job:default:a': ['near', 'further', 'all'] },
    found: [
      { type: 'JOB', name: 'ledger-service', updatedAt: '2026-01-01' },
      { type: 'DATASET', name: 'ledger.accounts', updatedAt: '2026-01-02' },
    ],
    stats: {
      '/stats/jobs': {
        DAY: [
          { startInterval: '2026-01-01T09:00:00Z', endInterval: '2026-01-01T10:00:00Z', count: 1 },
          { startInterval: '2026-01-01T10:00:00Z', endInterval: '2026-01-01T11:00:00Z', count: 2 },
        ],
      },
    },
  };

  it('give the part of a list that is asked for', async () => {
    const ask = await openPage('marquez', recorded);
    expect((await ask('/api/v1/jobs?limit=2&offset=1')).body).toEqual({
      totalCount: 4,
      jobs: ['b', 'c'],
    });
    expect((await ask('/api/v1/tags')).body).toEqual({ tags: [] });
  });

  it('follow the lineage as far as there is any', async () => {
    const ask = await openPage('marquez', recorded);
    const lineage = async (depth: number) =>
      (await ask(`/api/v1/lineage?nodeId=job:default:a&depth=${depth}`)).body;
    expect([await lineage(1), await lineage(2), await lineage(9)]).toEqual([
      'near',
      'further',
      'all',
    ]);
    expect((await ask('/api/v1/lineage?nodeId=job:default:b&depth=1')).status).toBe(404);
  });

  it('find by name, and count up to now', async () => {
    const ask = await openPage('marquez', recorded);
    const names = async (query: string) =>
      (await ask(`/api/v1/search?${query}`)).body.results.map(({ name }: { name: string }) => name);
    expect(await names('q=LEDGER&sort=NAME&limit=10')).toEqual([
      'ledger-service',
      'ledger.accounts',
    ]);
    expect(await names('q=ledger&sort=UPDATE_AT&limit=1')).toEqual(['ledger.accounts']);
    expect(await names('q=ledger&sort=NAME&limit=10&filter=JOB')).toEqual(['ledger-service']);

    const { body } = await ask('/api/v1/stats/jobs?period=DAY&timezone=UTC');
    expect(body.map(({ count }: { count: number }) => count)).toEqual([1, 2]);
    const behind = Date.parse(body[1].endInterval) - Date.now();
    expect(behind).toBeGreaterThanOrEqual(0);
    expect(behind).toBeLessThanOrEqual(3_600_000);
    expect(body[0].endInterval).toBe(body[1].startInterval);
  });
});

describe('the answers of Backstage', () => {
  const entity = (kind: string, name: string, spec: object = {}, owner?: string) => ({
    kind,
    metadata: { name, namespace: 'default', annotations: { 'example.com/source': name } },
    spec,
    relations:
      owner === undefined ? [] : [{ type: 'ownedBy', targetRef: `group:default/${owner}` }],
  });
  const recorded = {
    session: { backstageIdentity: { token: 'none' } },
    entities: [
      entity('Component', 'wallet', { type: 'service' }, 'payments'),
      entity('Component', 'ledger', { type: 'service' }, 'accounting'),
      entity('Component', 'ledger-db', { type: 'data-store' }, 'accounting'),
      entity('Group', 'accounting', { type: 'team' }),
    ],
  };
  const names = (items: Array<{ metadata: { name: string } }>): string[] =>
    items.map(({ metadata }) => metadata.name);

  it('choose, order and count the entities', async () => {
    const ask = await openPage('backstage', recorded);
    const query = async (filters: string[], more = '') => {
      const search = new URLSearchParams(filters.map((filter) => ['filter', filter]));
      const path = `/api/catalog/entities/by-query?${search}&orderField=metadata.name,asc${more}`;
      return names((await ask(path)).body.items);
    };
    expect(await query(['kind=component'])).toEqual(['ledger', 'ledger-db', 'wallet']);
    expect(await query(['kind=component,relations.ownedBy=group:default/accounting'])).toEqual([
      'ledger',
      'ledger-db',
    ]);
    expect(await query(['spec.type=service,spec.type=team'])).toEqual([
      'accounting',
      'ledger',
      'wallet',
    ]);
    expect(await query(['kind=group', 'spec.type=data-store'])).toEqual([
      'accounting',
      'ledger-db',
    ]);
    expect(await query(['metadata.annotations.example.com/source=wallet'])).toEqual(['wallet']);
    expect(await query(['kind=component,spec.system'])).toEqual([]);
    expect(await query(['kind=component'], '&fullTextFilterTerm=LEDGER')).toEqual([
      'ledger',
      'ledger-db',
    ]);
    expect(
      (await ask('/api/catalog/entity-facets?facet=spec.type&filter=kind=component')).body,
    ).toEqual({
      facets: {
        'spec.type': [
          { value: 'service', count: 2 },
          { value: 'data-store', count: 1 },
        ],
      },
    });
  });

  it('go from page to page', async () => {
    const ask = await openPage('backstage', recorded);
    const start = '/api/catalog/entities/by-query';
    const first = (
      await ask(`${start}?limit=2&filter=kind=component&orderField=metadata.name,desc`)
    ).body;
    expect([names(first.items), first.totalItems]).toEqual([['wallet', 'ledger-db'], 3]);
    expect(first.pageInfo.prevCursor).toBeUndefined();
    const second = (
      await ask(`${start}?limit=2&cursor=${encodeURIComponent(first.pageInfo.nextCursor)}`)
    ).body;
    expect(names(second.items)).toEqual(['ledger']);
    expect(second.pageInfo.nextCursor).toBeUndefined();
    const back = (
      await ask(`${start}?limit=2&cursor=${encodeURIComponent(second.pageInfo.prevCursor)}`)
    ).body;
    expect(names(back.items)).toEqual(['wallet', 'ledger-db']);
  });

  it('know the entities by their names, and offer no change', async () => {
    const ask = await openPage('backstage', recorded);
    expect((await ask('/api/catalog/entities/by-name/Component/default/ledger')).body.spec).toEqual(
      {
        type: 'service',
      },
    );
    expect((await ask('/api/catalog/entities/by-name/api/default/ledger')).status).toBe(404);
    const entityRefs = ['group:default/accounting', 'group:default/none'];
    const { items } = (await ask('/api/catalog/entities/by-refs', post({ entityRefs }))).body;
    expect([items[0].metadata.name, items[1]]).toEqual(['accounting', null]);
    const asked = ['read', 'create'].map((action) => ({
      id: action,
      permission: { attributes: { action } },
    }));
    expect((await ask('/api/permission/authorize', post({ items: asked }))).body.items).toEqual([
      { id: 'read', result: 'ALLOW' },
      { id: 'create', result: 'DENY' },
    ]);
    expect((await ask('/api/catalog/locations', post({ target: 'x' }))).status).toBe(403);
    expect((await ask('/api/search/query?term=wallet')).body.results).toMatchObject([
      { document: { title: 'wallet', location: '/default/component/wallet' } },
    ]);
  });
});

describe('a change of a page', () => {
  it('fails when what it changes is not there exactly once', () => {
    expect(replaced('a "/" b', /"(\/)"/, '"."')).toBe('a "." b');
    expect(() => replaced('a', /b/, 'c')).toThrow('/b/ is there 0 times, and not once');
    expect(() => replaced('bb', /b/, 'c')).toThrow('2 times');
  });
});
