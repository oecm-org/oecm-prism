// The pages of the portal, each with an address of its own so that it can be kept and shared. The demo
// has them in the fragment, after the model that is shown, such as "#/wallet/view/archi": it is a
// directory of files, which answers for no other address.

import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

export type Page =
  | { name: 'home' }
  | { name: 'viewer'; id: string; entry: string | undefined }
  | { name: 'files'; format: string | undefined; path: string | undefined };

/** Whether this is the demo, which has no server. */
export const DEMO = import.meta.env.MODE === 'demo';

const inFragment = (): RegExpExecArray | null => /^#\/([^/]+)(\/.*)?$/.exec(location.hash);
const addressNow = (): string =>
  DEMO ? (inFragment()?.[2] ?? '/') : location.pathname + location.search;
const urlOf = (address: string, model = shownModel()): string =>
  DEMO ? `#/${model}${address}` : address;

/** In the demo, the model that the address names. */
export function shownModel(): string | undefined {
  return DEMO ? inFragment()?.[1] : undefined;
}

/** In the demo, goes to the first page of a model. */
export function changeModel(id: string, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', urlOf('/', id));
  tell();
}

const listeners = new Set<() => void>();
const tell = (): void => {
  for (const listener of listeners) listener();
};
window.addEventListener('popstate', tell);

export function go(address: string, replace = false): void {
  if (address === addressNow()) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', urlOf(address));
  tell();
}

/** Calls the listener whenever the address changes, until the function that it returns is called. */
export function watchAddress(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAddress(): string {
  return useSyncExternalStore(watchAddress, addressNow);
}

export function usePage(): Page {
  return parsePage(useAddress());
}

export function parsePage(address: string): Page {
  const url = new URL(address, 'http://prism');
  const [area, id, ...rest] = url.pathname.split('/').slice(1).map(decode);
  if (area === 'view' && id)
    return { name: 'viewer', id, entry: url.searchParams.get('entry') ?? undefined };
  if (area === 'files')
    return { name: 'files', format: id || undefined, path: rest.join('/') || undefined };
  return { name: 'home' };
}

export function viewerAddress(id: string, entry?: string): string {
  const query = entry === undefined ? '' : `?${new URLSearchParams({ entry })}`;
  return `/view/${encodeURIComponent(id)}${query}`;
}

export function filesAddress(format?: string, path?: string): string {
  return ['/files', format, ...(path?.split('/') ?? [])]
    .filter((part) => part !== undefined)
    .map((part, index) => (index === 0 ? part : encodeURIComponent(part)))
    .join('/');
}

/** A link inside the portal. */
export function Link({
  href,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const open = (event: MouseEvent): void => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    go(href);
  };
  return <a {...rest} href={urlOf(href)} onClick={open} />;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
