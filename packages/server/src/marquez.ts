// Sends the OpenLineage export to Marquez, which has no way to read files by itself.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Delivery } from './registry.ts';
import type { ViewerEntry } from './state.ts';

interface Dataset {
  namespace: string;
  name: string;
}
interface LineageEvent {
  job?: { namespace: string; name: string };
  dataset?: Dataset;
  inputs?: Dataset[];
  outputs?: Dataset[];
}

/**
 * The namespace that has the lineage in Marquez: the one that Marquez makes by itself. Its lists open
 * with the first one, which would otherwise be that one, with nothing in it.
 */
const NAMESPACE = 'default';

/**
 * Makes Marquez show exactly the exported events. Events only ever add to Marquez, so the namespaces
 * that were sent before are deleted first; those of others in the same Marquez stay.
 */
export async function sendLineage({
  config,
  contents,
  records,
  signal,
}: Delivery): Promise<ViewerEntry[]> {
  const { api } = config.marquez!;
  const events = contents.flatMap((content) => together(JSON.parse(content)) as LineageEvent[]);
  const record = join(records, 'marquez.namespaces.json');
  const namespaces = namespacesOf(events);
  const before = await readNamespaces(record);
  await mkdir(dirname(record), { recursive: true });
  await writeFile(record, JSON.stringify([...new Set([...before, ...namespaces])]));
  for (const namespace of new Set([...before, ...namespaces]))
    await call(api, 'DELETE', `/api/v1/namespaces/${encodeURIComponent(namespace)}`, signal, [404]);
  // The export has no times, and says 1970, so that it is the same for the same model. Marquez shows
  // the time as that of the last change.
  const eventTime = new Date().toISOString();
  // One after the other: an event may refer to a dataset that an earlier one describes.
  for (const event of events)
    await call(api, 'POST', '/api/v1/lineage', signal, [], { ...event, eventTime });
  await writeFile(record, JSON.stringify(namespaces));
  return lineageEntries(events);
}

/**
 * Puts everything in one namespace. In the export, a table is in that of its data store, and Marquez
 * lists only one namespace at a time: of a model with 50 stores, the tables of the first one. The
 * name of a table says then which store it is in; the other names are identifiers in the model.
 */
function together(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(together);
  if (typeof value !== 'object' || value === null) return value;
  const moved = Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, together(inner)]),
  );
  const { namespace, name } = moved;
  if (typeof namespace !== 'string' || typeof name !== 'string') return moved;
  const identifier = namespace === NAMESPACE || name.startsWith(`${namespace}/`);
  return { ...moved, namespace: NAMESPACE, name: identifier ? name : `${namespace}.${name}` };
}

/** The pages of Marquez that show the graph around each job, or each dataset without jobs. */
function lineageEntries(events: LineageEvent[]): ViewerEntry[] {
  const entries = (kind: string, items: Array<Dataset | undefined>): ViewerEntry[] =>
    items
      .filter((item) => item !== undefined)
      .map(({ namespace, name }) => ({
        label: name,
        path: `/lineage/${kind}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
      }))
      .filter(({ path }, index, all) => all.findIndex((other) => other.path === path) === index)
      .sort((a, b) => a.label.localeCompare(b.label, 'en'));
  const jobs = entries(
    'job',
    events.map(({ job }) => job),
  );
  if (jobs.length > 0) return jobs;
  return entries(
    'dataset',
    events.map(({ dataset }) => dataset),
  );
}

function namespacesOf(events: LineageEvent[]): string[] {
  const all = events.flatMap(({ job, dataset, inputs = [], outputs = [] }) =>
    [job, dataset, ...inputs, ...outputs].flatMap((item) => (item ? [item.namespace] : [])),
  );
  return [...new Set(all)].sort();
}

async function readNamespaces(record: string): Promise<string[]> {
  try {
    const names = JSON.parse(await readFile(record, 'utf8')) as unknown;
    return Array.isArray(names) ? names.filter((name) => typeof name === 'string') : [];
  } catch {
    return [];
  }
}

async function call(
  api: string,
  method: string,
  path: string,
  signal: AbortSignal,
  accepted: number[],
  body?: unknown,
): Promise<void> {
  const response = await fetch(`${api}${path}`, {
    method,
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok && !accepted.includes(response.status))
    throw new Error(
      `Marquez answered ${response.status} to ${method} ${path}: ${text.slice(0, 300)}`,
    );
}
