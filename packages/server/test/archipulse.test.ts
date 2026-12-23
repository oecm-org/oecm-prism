import { createServer } from 'node:http';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { PrismState, ViewerState } from '../src/state.ts';
import { Prism } from '../src/prism.ts';
import { listen, testConfig, until, write } from './helpers.ts';

interface Workspace {
  id: string;
  name: string;
  description: string;
  version: number;
  model: string;
  members: string[];
}

/** Stands in for ArchiPulse: it keeps workspaces, and answers only to the account of Prism. */
async function fakeArchiPulse() {
  const workspaces = new Map<string, Workspace>();
  const service = { url: '', workspaces, refuses: '' };
  let made = 0;
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const answer = (status: number, value?: unknown, headers = {}): void => {
      response.writeHead(status, headers).end(value === undefined ? '' : JSON.stringify(value));
    };
    if (request.url === '/health') return answer(200, 'ok');
    const path = request.url!.replace('/api/v1', '');
    if (path === '/auth/login') {
      expect(JSON.parse(body)).toEqual({ email: 'prism', password: 'secret' });
      return answer(200, {}, { 'set-cookie': 'session=prism; Path=/; HttpOnly' });
    }
    if (request.headers.cookie !== 'session=prism') return answer(401);
    const [, , id = '', action] = path.split('/');
    const asked = `${request.method} ${path.replace(id, 'ID')}`;
    if (service.refuses !== '' && asked.includes(service.refuses))
      return answer(422, { error: 'model validation failed' });
    if (path === '/workspaces' && request.method === 'GET')
      return answer(200, [...workspaces.values()]);
    const taken = (name: string): boolean =>
      [...workspaces.values()].some((workspace) => workspace.name === name);
    if (path === '/workspaces') {
      if (taken(JSON.parse(body).name)) return answer(500, { error: 'duplicate key' });
      const workspace = {
        ...JSON.parse(body),
        id: `w${++made}`,
        version: 1,
        model: '',
        members: [],
      };
      workspaces.set(workspace.id, workspace);
      return answer(201, workspace);
    }
    if (path === '/users/lookup?email=reader') return answer(200, { id: 'u2', email: 'reader' });
    const workspace = workspaces.get(id);
    if (workspace === undefined) return answer(404);
    if (request.method === 'DELETE') workspaces.delete(id);
    if (request.method === 'PUT') {
      const { name, version } = JSON.parse(body) as Workspace;
      if (taken(name) || version !== workspace.version) return answer(500);
      workspace.name = name;
    }
    if (action === 'import') workspace.model = /filename="model\.xml"[^<]*(<.*>)/.exec(body)![1]!;
    if (action === 'members') {
      const { user_id: user, role } = JSON.parse(body) as Record<string, string>;
      workspace.members.push(`${user} ${role}`);
    }
    return action === 'import' ? answer(200, {}) : answer(204);
  });
  service.url = await listen(server);
  return service;
}

const viewer = (state: PrismState): ViewerState =>
  state.viewers.find(({ id }) => id === 'archipulse')!;

describe('sendArchitecture', () => {
  it('gives each export a workspace of its own, in the place of the one before', async () => {
    const service = await fakeArchiPulse();
    const own = {
      id: 'own',
      name: 'Own',
      description: 'Made by hand',
      version: 1,
      model: '',
      members: [],
    };
    service.workspaces.set('own', own);
    const config = await testConfig({
      ARCHIPULSE_URL: service.url,
      ARCHIPULSE_ADDRESS: ':8084',
      ARCHIPULSE_ACCOUNT: 'prism:secret',
      ARCHIPULSE_READER: 'reader',
    });
    const change = (value: object) =>
      write(config.model, { 'oecm.json': JSON.stringify({ oecm: '1.0', name: 'Shop', ...value }) });
    await change({ elements: ['Orders', 'Stock'] });
    const prism = new Prism(config);
    onTestFinished(() => prism.stop());
    await prism.start();
    const settled = (status: string, workspace?: string) =>
      until(
        () => viewer(prism.store.state),
        (now) =>
          now.status === status &&
          (workspace === undefined || now.entries[0]?.path.includes(`/ws/${workspace}/`) === true),
      );

    expect(await settled('ready', 'w1')).toMatchObject({
      address: ':8084',
      entries: [{ path: '/#/ws/w1/view/application-landscape/map' }],
    });
    expect([...service.workspaces.values()]).toMatchObject([
      own,
      {
        name: 'Shop',
        model: '<element name="Orders"/><element name="Stock"/>',
        members: ['u2 viewer'],
      },
    ]);

    await change({ elements: ['Orders'] });
    await settled('ready', 'w2');
    expect([...service.workspaces.keys()]).toEqual(['own', 'w2']);
    expect(service.workspaces.get('w2')!.name).toBe('Shop');

    // One that it refuses leaves the one before it.
    service.refuses = 'import';
    await change({ elements: ['Refused'] });
    const failed = await settled('failed', 'w2');
    expect(failed.message).toContain('422 to POST /workspaces/w3/import: {"error":"model valid');
    expect([...service.workspaces.keys()]).toEqual(['own', 'w2', 'w3']);

    service.refuses = '';
    await change({ elements: [] });
    expect((await settled('empty')).entries).toEqual([]);
    expect([...service.workspaces.keys()]).toEqual(['own']);
  });
});
