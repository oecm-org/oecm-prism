// Runs the scripts of a page without the page.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';

export type Ask = (path: string, init?: RequestInit) => Promise<{ status: number; body: any }>;

/** Loads the scripts that answer the page of a service, with what was recorded. */
export async function openPage(service: string, recorded: unknown): Promise<Ask> {
  const asked: string[] = [];
  const window = {
    fetch: async (input: string | Request) => {
      asked.push(input instanceof Request ? input.url : input);
      return Response.json(recorded);
    },
  };
  const location = { search: '?model=wallet' };
  const stored = new Map<string, string>();
  const localStorage = { setItem: (name: string, value: string) => stored.set(name, value) };
  const context = createContext({
    window,
    location,
    localStorage,
    ...{ URL, URLSearchParams, Request, Response, EventTarget, atob, btoa },
  });
  for (const script of ['replay.js', `${service}.js`])
    runInContext(await readFile(join(import.meta.dirname, '../pages', script), 'utf8'), context);
  if (asked.join() !== `../../models/wallet/answers/${service}.json`)
    throw new Error(`It read ${asked.join()}`);
  return async (path, init) => {
    const response = await (window.fetch as typeof fetch)(
      new Request(new URL(path, 'https://example.com'), init),
    );
    return { status: response.status, body: await response.json() };
  };
}
