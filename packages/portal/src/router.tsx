// The pages of the menu, each with an address of its own so that it can be kept and shared.

import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

export type Page =
  | { name: 'overview' }
  | { name: 'viewer'; id: string; entry: string | undefined }
  | { name: 'files'; format: string | undefined; path: string | undefined };

const listeners = new Set<() => void>();
const tell = (): void => {
  for (const listener of listeners) listener();
};
window.addEventListener('popstate', tell);

export function go(address: string, replace = false): void {
  if (address === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', address);
  tell();
}

export function usePage(): Page {
  const address = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => location.pathname + location.search,
  );
  return parsePage(address);
}

export function parsePage(address: string): Page {
  const url = new URL(address, 'http://prism');
  const [area, id, ...rest] = url.pathname.split('/').slice(1).map(decode);
  if (area === 'view' && id)
    return { name: 'viewer', id, entry: url.searchParams.get('entry') ?? undefined };
  if (area === 'files')
    return { name: 'files', format: id || undefined, path: rest.join('/') || undefined };
  return { name: 'overview' };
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

/** A link inside the menu. */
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
  return <a {...rest} href={href} onClick={open} />;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
