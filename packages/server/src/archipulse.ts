// Sends the ArchiMate export to ArchiPulse, which has no way to read files by itself. It also shows
// nothing without an account, so the gateway signs in with one.

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Account } from './config.ts';
import type { Delivery } from './registry.ts';
import type { ViewerEntry } from './state.ts';

/** The workspaces that Prism made are known by this text. ArchiPulse shows it below their name. */
const DESCRIPTION = 'The model that OECM Prism shows';

interface Workspace {
  id: string;
  description: string;
  version: number;
}

/** A page of ArchiPulse with its filters, which name elements by their identifiers in the model. */
interface SavedView {
  view_type: string;
  name: string;
  filters: object;
}

/** The views that were saved of each model, and the workspace that may have newer ones of one. */
interface Kept {
  workspace: string;
  model: string;
  views: Record<string, SavedView[]>;
}

/**
 * Whether the gateway passes on what a page sends: a saved view, but no change of what comes from the
 * model. Signing in and out changes nothing, since the gateway sets the session.
 */
export const maySend = (path: string): boolean =>
  /^\/api\/v1\/(auth\/log(in|out)|workspaces\/[\w-]+\/saved-views(\/[\w-]+)?)$/.test(path);

/** Signs in, and gives the cookie that ArchiPulse then knows the account by. */
export async function signIn(
  url: string,
  { name, password }: Account,
  signal = AbortSignal.timeout(10_000),
): Promise<string> {
  const response = await fetch(`${url}/api/v1/auth/login`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: name, password }),
  });
  await response.body?.cancel();
  const cookie = response.headers.getSetCookie()[0]?.split(';')[0];
  if (!response.ok || cookie === undefined)
    throw new Error(`ArchiPulse answered ${response.status} to the account "${name}"`);
  return cookie;
}

/**
 * Makes ArchiPulse show exactly the exported model. An import only ever adds to a workspace, so each
 * export gets one of its own, which takes the place of the one before, with the views that were saved
 * of the model.
 */
export async function sendArchitecture({
  config,
  model,
  name,
  contents,
  records,
  signal,
}: Delivery): Promise<ViewerEntry[]> {
  const { url, account, reader } = config.archipulse!;
  const cookie = await signIn(url, account, signal);
  const call = async <Answer>(
    method: string,
    path: string,
    body?: object,
    patience = 30_000,
  ): Promise<Answer> => {
    const form = body instanceof FormData;
    const response = await fetch(`${url}/api/v1${path}`, {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(patience)]),
      headers: { cookie, ...(form ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(
        `ArchiPulse answered ${response.status} to ${method} ${path}: ${text.slice(0, 300)}`,
      );
    return (text === '' ? undefined : JSON.parse(text)) as Answer;
  };

  const workspaces = await call<Workspace[]>('GET', '/workspaces');
  const content = contents.find((text) => /<element\s/.test(text));
  let added: Workspace | undefined;
  const settings = { name, purpose: 'as-is', description: DESCRIPTION };
  if (content !== undefined) {
    // No two workspaces have the same name, so it has another one until the one before is gone.
    added = await call<Workspace>('POST', '/workspaces', { ...settings, name: randomUUID() });
    const { id } = added;
    const form = new FormData();
    form.set('file', new Blob([content]), 'model.xml');
    await call('POST', `/workspaces/${id}/import`, form, 300_000);
    const user = await call<{ id: string }>(
      'GET',
      `/users/lookup?email=${encodeURIComponent(reader)}`,
    );
    // An editor can also change the model, which the gateway does not pass on.
    const member = { user_id: user.id, email: reader, role: 'editor' };
    await call('POST', `/workspaces/${id}/members`, member);
  }

  const record = join(records, 'archipulse.views.json');
  const { workspace, model: before, views } = await readKept(record);
  // Read only now, so that a view that was saved during the import counts.
  if (workspaces.some(({ id }) => id === workspace)) {
    const path = `/workspaces/${workspace}/saved-views?limit=500`;
    const { items } = await call<{ items: SavedView[] }>('GET', path);
    views[before] = items.map(({ view_type, name, filters }) => ({ view_type, name, filters }));
  }
  if (added !== undefined)
    for (const view of views[model] ?? [])
      await call('POST', `/workspaces/${added.id}/saved-views`, view);
  await writeKept(record, { workspace: added?.id ?? '', model, views });

  // Also those of an attempt that failed.
  for (const { id, description } of workspaces)
    if (description === DESCRIPTION) await call('DELETE', `/workspaces/${id}`);
  if (added === undefined) return [];
  const { id, version } = added;
  await call('PUT', `/workspaces/${id}`, { ...settings, version });
  return [{ label: 'ArchiPulse', path: `/#/ws/${id}/view/application-landscape/map` }];
}

async function readKept(record: string): Promise<Kept> {
  try {
    return JSON.parse(await readFile(record, 'utf8')) as Kept;
  } catch {
    return { workspace: '', model: '', views: {} };
  }
}

/** Views that were saved are nowhere else, so the file is never there in part. */
async function writeKept(record: string, kept: Kept): Promise<void> {
  await mkdir(join(record, '..'), { recursive: true });
  await writeFile(`${record}.new`, JSON.stringify(kept));
  await rename(`${record}.new`, record);
}
