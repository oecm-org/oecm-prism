import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { forgetOrphans } from '../src/backstage.ts';
import { listen } from './helpers.ts';

const TASKS = '/api/catalog/.backstage/scheduler/v1/tasks';

describe('forgetOrphans', () => {
  let runs = 0;
  let triggers = 0;
  /** How many times the tasks are asked for until a cleanup that was started has run. */
  let takes = 2;
  const backstage = createServer((request, response) => {
    const answer = (status: number, body: unknown): void => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const asked = `${request.method} ${request.url}`;
    if (asked === 'GET /api/auth/guest/refresh')
      return answer(200, { backstageIdentity: { token: 'guest' } });
    if (request.headers.authorization !== 'Bearer guest') return answer(401, {});
    if (asked === `POST ${TASKS}/catalog_orphan_cleanup/trigger`) {
      triggers += 1;
      return answer(200, {});
    }
    if (asked !== `GET ${TASKS}`) return answer(404, {});
    if (triggers > runs && takes-- === 0) runs += 1;
    const taskState = { status: 'idle', lastRunEndedAt: `run ${runs}` };
    answer(200, {
      tasks: [
        { taskId: 'other', taskState: { lastRunEndedAt: `${Math.random()}` } },
        { taskId: 'catalog_orphan_cleanup', taskState },
      ],
    });
  });

  afterEach(() => {
    [runs, triggers, takes] = [0, 0, 2];
  });

  it('starts the cleanup, and waits until it has run', async () => {
    await forgetOrphans(await listen(backstage));
    expect([triggers, runs]).toEqual([1, 1]);
  });

  it('gives up on a cleanup that does not end, and on a server that does not know it', async () => {
    takes = Infinity;
    await expect(forgetOrphans(await listen(backstage), 600)).rejects.toThrow(/timeout/);
    const other = createServer((_request, response) => response.writeHead(404).end());
    await expect(forgetOrphans(await listen(other))).rejects.toThrow('answered with 404');
  });
});
