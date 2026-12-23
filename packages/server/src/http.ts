// Serves the portal, its state, the exported files, the sites and the pages of the viewers.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { Config } from './config.ts';
import { closedPolicy, hostAllowed } from './policy.ts';
import type { Prism } from './prism.ts';
import { SITES } from './sites.ts';

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export function createHttpServer(prism: Prism, config: Config): Server {
  return createServer((request, response) => {
    handle(prism, config, request, response).catch((error: unknown) => {
      console.error(error);
      if (response.headersSent) response.destroy();
      else fail(response, 500, 'The server failed; its log has the details');
    });
  });
}

async function handle(
  prism: Prism,
  config: Config,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'same-origin');
  // A page of another site must not read the model by pointing its own name at this server.
  const host = request.headers.host ?? '';
  if (!hostAllowed(host, config.allowedHosts))
    return fail(response, 403, 'This server does not answer to that name; PRISM_HOSTS sets which');

  let path: string;
  let query: URLSearchParams;
  try {
    const url = new URL(request.url ?? '/', 'http://prism');
    path = decodeURIComponent(url.pathname);
    query = url.searchParams;
  } catch {
    return fail(response, 400, 'Not a valid address');
  }

  if (path === '/api/export') {
    if (request.method !== 'POST') return notAllowed(response, 'POST');
    if (!sameOrigin(request, host)) return fail(response, 403, 'Only the portal may ask for this');
    prism.export();
    response.writeHead(202).end();
    return;
  }
  if (path === '/api/model') {
    if (request.method !== 'POST') return notAllowed(response, 'POST');
    if (!sameOrigin(request, host)) return fail(response, 403, 'Only the portal may ask for this');
    if (!prism.show(query.get('id') ?? '')) return fail(response, 404, 'There is no such model');
    response.writeHead(202).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return notAllowed(response, 'GET');
  if (path === '/api/state') return sendJson(response, prism.store.state);
  if (path === '/api/events') return sendEvents(prism, request, response);

  const [, area, id = '', ...rest] = path.split('/');
  if (area === 'api') return fail(response, 404, 'There is nothing here');
  if (area === 'exports') {
    const name = rest.join('/');
    // Only what was exported, not whatever else a viewer keeps in the same directory.
    const format = prism.store.state.formats.find((candidate) => candidate.id === id);
    if (!format?.files.some((file) => file.path === name))
      return fail(response, 404, 'There is no such export');
    // Exports hold text of the model, which must not run as a page of this server.
    response.setHeader('content-type', 'text/plain; charset=utf-8');
    response.setHeader('content-security-policy', "default-src 'none'; sandbox");
    if (query.has('download'))
      response.setHeader(
        'content-disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(rest.at(-1)!)}`,
      );
    return sendFile(request, response, join(config.exports, id), name);
  }
  if (area === 'viewers') {
    // The files of a page are looked up next to it, so its address has to end in a slash.
    if (rest.length === 0) {
      response.writeHead(308, { location: `/viewers/${encodeURIComponent(id)}/` }).end();
      return;
    }
    if (!prism.store.state.viewers.some((viewer) => viewer.id === id))
      return fail(response, 404, 'There is no such viewer');
    response.setHeader('content-security-policy', `${closedPolicy()}; frame-ancestors 'self'`);
    const name = rest.join('/');
    if (id in SITES) {
      // DomainMap looks for a LikeC4 page below its own address, to link to it.
      const linked = id === 'domain-map' && rest[0] === 'likec4';
      const site = prism.site(linked ? 'likec4' : id);
      if (linked && site === undefined) {
        response.writeHead(204).end();
        return;
      }
      if (site === undefined) return fail(response, 404, 'This viewer is not ready yet');
      return sendFile(request, response, site, linked ? rest.slice(1).join('/') : name);
    }
    return sendFile(request, response, join(config.portal, 'viewers', id), name);
  }
  // The portal has pages of its own, such as /view/likec4, which are all in one document.
  const isPage = extname(path) === '' || area === 'view' || area === 'files';
  if (path.startsWith('/assets/'))
    response.setHeader('cache-control', 'public, max-age=31536000, immutable');
  response.setHeader(
    'content-security-policy',
    `${closedPolicy(frameSources(config, host))}; frame-ancestors 'self'`,
  );
  return sendFile(request, response, config.portal, isPage ? 'index.html' : path.slice(1));
}

/** The servers that the portal shows in frames, as the browser that asked for `host` reaches them. */
function frameSources(config: Config, host: string): string[] {
  // A policy cannot name an IPv6 address.
  const name = host.startsWith('[') ? '*' : host.replace(/:\d+$/, '');
  const { structurizr, archipulse, backstage, marquez } = config;
  return [structurizr, archipulse, backstage, marquez].flatMap((service) => {
    if (service === undefined) return [];
    const { address } = service;
    // The browser also takes "http:" for the same name and port with HTTPS.
    return [address.startsWith(':') ? `http://${name}${address}` : new URL(address).origin];
  });
}

function sameOrigin(request: IncomingMessage, host: string): boolean {
  const { origin } = request.headers;
  return origin !== undefined && URL.canParse(origin) && new URL(origin).host === host;
}

async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  directory: string,
  name: string,
): Promise<void> {
  const root = resolve(directory);
  let file = resolve(root, name === '' ? 'index.html' : name);
  if (name.includes('\0') || (file !== root && !file.startsWith(root + sep)))
    return fail(response, 404, 'There is no such page');
  let found = await stat(file).catch(() => undefined);
  if (found?.isDirectory()) {
    file = join(file, 'index.html');
    found = await stat(file).catch(() => undefined);
  }
  if (!found?.isFile()) return fail(response, 404, 'There is no such page');

  const etag = `"${found.size.toString(36)}-${Math.round(found.mtimeMs).toString(36)}-${found.ino.toString(36)}"`;
  response.setHeader('etag', etag);
  if (!response.hasHeader('cache-control')) response.setHeader('cache-control', 'no-cache');
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304).end();
    return;
  }
  if (!response.hasHeader('content-type'))
    response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  response.setHeader('content-length', found.size);
  response.writeHead(200);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file)
    .on('error', () => response.destroy())
    .pipe(response);
}

function sendJson(response: ServerResponse, value: unknown): void {
  response
    .writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    })
    .end(JSON.stringify(value));
}

/** Sends the state now and whenever it changes, as server-sent events. */
function sendEvents(prism: Prism, request: IncomingMessage, response: ServerResponse): void {
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    // Proxies such as nginx would hold the events back otherwise.
    'x-accel-buffering': 'no',
  });
  const send = (state: unknown): void => {
    response.write(`data: ${JSON.stringify(state)}\n\n`);
  };
  send(prism.store.state);
  const unsubscribe = prism.store.subscribe(send);
  const heartbeat = setInterval(() => response.write(':\n\n'), 20_000);
  request.once('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}

function notAllowed(response: ServerResponse, allow: string): void {
  response.setHeader('allow', allow);
  fail(response, 405, `Only ${allow} works here`);
}

function fail(response: ServerResponse, status: number, message: string): void {
  response
    .writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    .end(`${message}\n`);
}
