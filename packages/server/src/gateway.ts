// The only way into the closed network that Prism and the viewers run in (compose.yaml), and no way
// out of it: each port leads to one fixed server inside. What the viewers with a server of their own
// lack is added here: they answer only to the names of Prism, and their pages may not send anything
// to another server.

import {
  createServer,
  request as send,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { Duplex } from 'node:stream';
import { ConfigError, readHosts } from './config.ts';
import { closedPolicy, hostAllowed } from './policy.ts';

export interface Route {
  port: number;
  /** The server that the port leads to. */
  target: URL;
  /** Whether the pages get the policy here. Prism gives its own a policy itself. */
  closes: boolean;
}

/** Headers that belong to one connection, and not to the message that is passed on. */
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'upgrade'];

/**
 * Reads the routes: GATEWAY_PRISM leads to Prism, and GATEWAY_SERVICES to the other servers. Both
 * hold pairs such as "8081=http://structurizr:8080", with spaces between them.
 */
export function readRoutes(env: NodeJS.ProcessEnv = process.env): Route[] {
  const read = (name: string, closes: boolean): Route[] =>
    (env[name] ?? '')
      .split(/\s+/)
      .filter((pair) => pair !== '')
      .map((pair) => {
        const [, port, url] = /^(\d+)=(http:\/\/.+)$/.exec(pair) ?? [];
        if (port === undefined || url === undefined || !URL.canParse(url))
          throw new ConfigError(`${name} must have pairs of a port and an http URL, not "${pair}"`);
        return { port: Number(port), target: new URL(url), closes };
      });
  const routes = [...read('GATEWAY_PRISM', false), ...read('GATEWAY_SERVICES', true)];
  if (routes.length === 0) throw new ConfigError('GATEWAY_PRISM must say where Prism is');
  return routes;
}

export function createGateway(route: Route, allowedHosts: readonly string[]): Server {
  const { target, closes } = route;
  const options = (request: IncomingMessage) => ({
    host: target.hostname.replace(/^\[|\]$/g, ''),
    port: target.port || 80,
    method: request.method,
    // Only the path counts: an address of another server does not lead there.
    path: request.url?.replace(/^https?:\/\/[^/]*/i, '') || '/',
  });

  const server = createServer((request, response) => {
    if (!hostAllowed(request.headers.host ?? '', allowedHosts))
      return fail(
        response,
        403,
        'This server does not answer to that name; PRISM_HOSTS sets which',
      );
    const upstream = send({ ...options(request), headers: passedOn(request.headers) }, (answer) => {
      const headers = passedOn(answer.headers);
      if (closes) {
        // Next to a policy that the service has itself: the browser then keeps to both.
        const own = headers['content-security-policy'];
        headers['content-security-policy'] = [own ?? [], closedPolicy()].flat();
        // Browsers look up the names of links ahead of time, which no policy stops.
        headers['x-dns-prefetch-control'] = 'off';
      }
      response.writeHead(answer.statusCode ?? 502, answer.statusMessage, headers);
      answer.pipe(response);
      answer.once('error', () => response.destroy());
    });
    upstream.once('error', () => {
      if (response.headersSent) response.destroy();
      else fail(response, 502, `${target.hostname} does not answer. It may still be starting.`);
    });
    response.once('close', () => upstream.destroy());
    request.pipe(upstream);
  });

  // WebSockets.
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    if (!hostAllowed(request.headers.host ?? '', allowedHosts)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const upstream = send({ ...options(request), headers: request.headers });
    upstream.once('upgrade', (answer: IncomingMessage, other: Duplex, first: Buffer) => {
      other.on('error', () => other.destroy());
      socket.write(`${statusLine(answer)}${rawHeaders(answer)}\r\n`);
      if (first.length > 0) socket.write(first);
      if (head.length > 0) other.write(head);
      other.pipe(socket).once('close', () => other.destroy());
      socket.pipe(other).once('close', () => socket.destroy());
    });
    upstream.once('response', (answer: IncomingMessage) => {
      socket.write(`${statusLine(answer)}Connection: close\r\n\r\n`);
      answer.pipe(socket);
    });
    upstream.once('error', () => socket.destroy());
    upstream.end();
  });
  return server;
}

function passedOn(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  return Object.fromEntries(
    Object.entries(headers).filter(
      (entry): entry is [string, string | string[]] =>
        entry[1] !== undefined && !HOP_BY_HOP.includes(entry[0]),
    ),
  );
}

const statusLine = ({ statusCode, statusMessage }: IncomingMessage): string =>
  `HTTP/1.1 ${statusCode} ${statusMessage}\r\n`;

function rawHeaders({ rawHeaders: raw }: IncomingMessage): string {
  let text = '';
  for (let index = 0; index < raw.length; index += 2)
    text += `${raw[index]}: ${raw[index + 1]}\r\n`;
  return text;
}

function fail(response: ServerResponse, status: number, message: string): void {
  response
    .writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    .end(`${message}\n`);
}
