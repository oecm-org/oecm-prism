// Sends the ArchiMate export to ArchiPulse, which has no way to read files by itself. It also shows
// nothing without an account, so the gateway signs in as one that can only read.

import { randomUUID } from 'node:crypto';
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
 * export gets one of its own, which takes the place of the one before.
 */
export async function sendArchitecture({
  config,
  name,
  contents,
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
  const model = contents.find((content) => /<element\s/.test(content));
  let added: Workspace | undefined;
  const settings = { name, purpose: 'as-is', description: DESCRIPTION };
  if (model !== undefined) {
    // No two workspaces have the same name, so it has another one until the one before is gone.
    added = await call<Workspace>('POST', '/workspaces', { ...settings, name: randomUUID() });
    const { id } = added;
    const form = new FormData();
    form.set('file', new Blob([model]), 'model.xml');
    await call('POST', `/workspaces/${id}/import`, form, 300_000);
    const user = await call<{ id: string }>(
      'GET',
      `/users/lookup?email=${encodeURIComponent(reader)}`,
    );
    const member = { user_id: user.id, email: reader, role: 'viewer' };
    await call('POST', `/workspaces/${id}/members`, member);
  }
  // Also those of an attempt that failed.
  for (const { id, description } of workspaces)
    if (description === DESCRIPTION) await call('DELETE', `/workspaces/${id}`);
  if (added === undefined) return [];
  const { id, version } = added;
  await call('PUT', `/workspaces/${id}`, { ...settings, version });
  return [{ label: 'ArchiPulse', path: `/#/ws/${id}/view/application-landscape/map` }];
}
