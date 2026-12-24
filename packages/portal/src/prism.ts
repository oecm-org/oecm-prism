// The state of the server, and how the portal words it.

import type { FormatState, PrismState, ViewerEntry, ViewerState } from '@oecm-prism/server/state';
import { useSyncExternalStore } from 'react';
import { connectDemo } from './demo.ts';
import { changeModel, DEMO } from './router.tsx';

export type {
  FormatState,
  ModelChoice,
  ModelState,
  PrismState,
  ViewerEntry,
  ViewerState,
} from '@oecm-prism/server/state';

interface Connection {
  state: PrismState | undefined;
  connected: boolean;
}

let connection: Connection = { state: undefined, connected: true };
const listeners = new Set<() => void>();

function change(next: Partial<Connection>): void {
  connection = { ...connection, ...next };
  for (const listener of listeners) listener();
}

/**
 * Listens for the state while the page is visible. Browsers open only six connections to one
 * server, so if tabs in the background kept theirs, a seventh tab would show nothing at all.
 */
export function connect(): void {
  if (DEMO) return void connectDemo((state) => change({ state }));
  let events: EventSource | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const open = (): void => {
    clearTimeout(retry);
    events?.close();
    events = undefined;
    if (document.hidden) return;
    const source = new EventSource('/api/events');
    source.onmessage = (event: MessageEvent<string>) =>
      change({ state: JSON.parse(event.data) as PrismState, connected: true });
    source.onerror = () => {
      change({ connected: false });
      // The browser tries again by itself, unless the answer was no event stream, as from a proxy.
      if (source.readyState === EventSource.CLOSED) retry = setTimeout(open, 3000);
    };
    events = source;
  };
  document.addEventListener('visibilitychange', open);
  open();
}

export function useConnection(): Connection {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => connection,
  );
}

export async function exportAgain(): Promise<void> {
  await fetch('/api/export', { method: 'POST' });
}

export async function showModel(id: string): Promise<void> {
  if (DEMO) return changeModel(id);
  await fetch(`/api/model?id=${encodeURIComponent(id)}`, { method: 'POST' });
}

export const STATUS: Readonly<Record<ViewerState['status'], string>> = {
  waiting: 'Preparing',
  ready: 'Ready',
  updating: 'Exporting',
  empty: 'Nothing in the model',
  failed: 'Failed',
  offline: 'Not running',
};

/** Whether there is a page to open now, even if it shows an earlier model. */
export function canOpen(viewer: ViewerState): boolean {
  return viewer.entries.length > 0 && !['waiting', 'empty', 'offline'].includes(viewer.status);
}

/** The address that shows an entry of a viewer in the browser. */
export function addressOf(viewer: ViewerState, entry: ViewerEntry): string {
  if (viewer.kind === 'site') return entry.path;
  if (viewer.kind === 'files') return `${viewer.address}?file=${encodeURIComponent(entry.path)}`;
  const base = viewer.address.startsWith(':')
    ? `${location.protocol}//${location.hostname}${viewer.address}`
    : viewer.address;
  return `${base}${entry.path}`;
}

/** Where the browser gets an exported file. */
export function exportAddress({ shown }: PrismState, format: string, path: string): string {
  const file = [format, ...path.split('/')].map(encodeURIComponent).join('/');
  return `${DEMO ? `models/${shown}` : ''}/exports/${file}`;
}

export function filesOf(viewer: ViewerState, formats: FormatState[]): FormatState[] {
  return formats.filter(({ id, files }) => viewer.formats.includes(id) && files.length > 0);
}

export function count(amount: number, one: string, many = `${one}s`): string {
  return `${amount.toLocaleString('en')} ${amount === 1 ? one : many}`;
}

export function size(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(bytes < 10_000 ? 1 : 0)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
