// Has Backstage forget what is no longer in its catalog file. By itself it does so every thirty
// seconds, which has no setting, and shows both the old and the new entities until then.

const SCHEDULER = '/api/catalog/.backstage/scheduler/v1/tasks';
const CLEANUP = 'catalog_orphan_cleanup';

interface Task {
  taskId: string;
  taskState?: { status?: string; lastRunEndedAt?: string };
}

/** Comes back once the cleanup has run, or after about `patience` milliseconds without it. */
export async function forgetOrphans(url: string, patience = 10_000): Promise<void> {
  const signal = AbortSignal.timeout(patience);
  const ask = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const response = await fetch(`${url}${path}`, { ...init, signal });
    if (!response.ok) throw new Error(`${path} answered with ${response.status}`);
    return response;
  };
  const guest = (await (
    await ask('/api/auth/guest/refresh', { headers: { 'x-requested-with': 'XMLHttpRequest' } })
  ).json()) as { backstageIdentity: { token: string } };
  const headers = { authorization: `Bearer ${guest.backstageIdentity.token}` };
  const lastRun = async (): Promise<string | undefined> => {
    const { tasks } = (await (await ask(SCHEDULER, { headers })).json()) as { tasks: Task[] };
    return tasks.find(({ taskId }) => taskId === CLEANUP)?.taskState?.lastRunEndedAt;
  };

  const before = await lastRun();
  await ask(`${SCHEDULER}/${CLEANUP}/trigger`, { method: 'POST', headers });
  while ((await lastRun()) === before) await new Promise((resolve) => setTimeout(resolve, 250));
}
