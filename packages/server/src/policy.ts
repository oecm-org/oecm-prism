// The policy that keeps what a page shows in the browser: the page may load from and send to only
// the server that it came from. So a viewer cannot fetch a font or a picture from the internet, and
// cannot send the model anywhere, whatever its own code or a text of the model asks for.

import type { IncomingMessage } from 'node:http';

/** The content security policy of a page. `frames` are the other servers that it may show in a frame. */
export function closedPolicy(frames: readonly string[] = []): string {
  return [
    // The viewers bring their own scripts and styles in their pages; what counts is where data goes.
    "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'",
    // Without a list of its own, the one above holds for frames.
    ...(frames.length > 0 ? [`frame-src 'self' ${frames.join(' ')}`] : []),
    "form-action 'self'",
    "base-uri 'self'",
  ].join('; ');
}

/** Whether a request names this server as it is known; the port does not matter. */
export function hostAllowed(host: string, allowed: readonly string[]): boolean {
  if (allowed.includes('*')) return true;
  return allowed.includes(host.toLowerCase().replace(/:\d+$/, ''));
}

/** Whether a page of this server sent the request, and not one of another website. */
export function sameOrigin({ headers }: IncomingMessage, host: string): boolean {
  const { origin } = headers;
  return origin !== undefined && URL.canParse(origin) && new URL(origin).host === host;
}
