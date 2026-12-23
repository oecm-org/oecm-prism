// The only way into the closed network that Prism and the viewers run in (compose.yaml), and no way
// out of it: each port leads to one fixed server inside. What the viewers with a server of their own
// lack is added here: they answer only to the names of Prism, their pages may not send anything to
// another server, and none of them asks for a password.

import {
  createServer,
  request as send,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { Duplex } from 'node:stream';
import { maySend, signIn } from './archipulse.ts';
import { ConfigError, readAccount, type Account } from './config.ts';
import { closedPolicy, hostAllowed, sameOrigin } from './policy.ts';

export interface Route {
  port: number;
  /** The server that the port leads to. */
  target: URL;
  /** Whether the pages get the policy here. Prism gives its own a policy itself. */
  closes: boolean;
  /** Whom everyone is to the service, when it is ArchiPulse and wants to know. */
  account?: Account;
}

const READS = ['GET', 'HEAD'];

/** Headers that belong to one connection, and not to the message that is passed on. */
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'upgrade'];

/**
 * Reads the routes: GATEWAY_PRISM leads to Prism, and GATEWAY_SERVICES to the other servers. Both
 * hold pairs such as "8081=http://structurizr:8080", with spaces between them. GATEWAY_ACCOUNTS has
 * the account of a port, such as "8084=name:password".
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
  for (const pair of (env['GATEWAY_ACCOUNTS'] ?? '').split(/\s+/).filter((text) => text !== '')) {
    const [, port, account] = /^(\d+)=(.+)$/.exec(pair) ?? [];
    const route = routes.find((candidate) => candidate.port === Number(port));
    if (route === undefined || account === undefined)
      throw new ConfigError(
        'GATEWAY_ACCOUNTS must have pairs of a port with a service and an account',
      );
    route.account = readAccount('GATEWAY_ACCOUNTS', account);
  }
  return routes;
}

export function createGateway(route: Route, allowedHosts: readonly string[]): Server {
  const { target, closes, account } = route;
  const silent = `${target.hostname} does not answer. It may still be starting.`;
  const options = (request: IncomingMessage) => ({
    host: target.hostname.replace(/^\[|\]$/g, ''),
    port: target.port || 80,
    method: request.method,
    // Only the path counts: an address of another server does not lead there.
    path: request.url?.replace(/^https?:\/\/[^/]*/i, '') || '/',
  });

  let session: Promise<string> | undefined;
  /** The headers that a service gets. The browser never has a session, so it cannot name one. */
  const headersOf = async (request: IncomingMessage): Promise<Headers> => {
    const headers = passedOn(request.headers);
    if (account === undefined) return headers;
    // A page that is loaded again gets a new session, in case ArchiPulse does not know the old one.
    if (options(request).path === '/') session = undefined;
    session ??= signIn(target.origin, account);
    try {
      return { ...headers, cookie: await session };
    } catch (error) {
      session = undefined;
      throw error;
    }
  };

  const pass = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!hostAllowed(request.headers.host ?? '', allowedHosts))
      return fail(
        response,
        403,
        'This server does not answer to that name; PRISM_HOSTS sets which',
      );
    if (account !== undefined && !READS.includes(request.method!)) {
      if (!maySend(request.url!) || !sameOrigin(request, request.headers.host!)) {
        // The answer of ArchiPulse itself, which its pages explain.
        response
          .writeHead(403, { 'content-type': 'application/json' })
          .end('{"error":"forbidden"}');
        return;
      }
    }
    const headers = await headersOf(request);
    if (response.destroyed) return;
    const upstream = send({ ...options(request), headers }, (answer) => {
      const given = passedOn(answer.headers);
      if (account !== undefined) delete given['set-cookie'];
      if (closes) {
        // Next to a policy that the service has itself: the browser then keeps to both.
        const own = given['content-security-policy'];
        given['content-security-policy'] = [own ?? [], closedPolicy()].flat();
        // Browsers look up the names of links ahead of time, which no policy stops.
        given['x-dns-prefetch-control'] = 'off';
      }
      response.writeHead(answer.statusCode ?? 502, answer.statusMessage, given);
      answer.pipe(response);
      answer.once('error', () => response.destroy());
    });
    upstream.once('error', () => {
      if (response.headersSent) response.destroy();
      else fail(response, 502, silent);
    });
    response.once('close', () => upstream.destroy());
    request.pipe(upstream);
  };
  const server = createServer((request, response) => {
    pass(request, response).catch((error: Error) => {
      console.error(error.message);
      fail(response, 502, silent);
    });
  });

  // WebSockets.
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    if (!hostAllowed(request.headers.host ?? '', allowedHosts)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const { cookie, ...headers } = request.headers;
    if (cookie !== undefined && account === undefined) headers['cookie'] = cookie;
    const upstream = send({ ...options(request), headers });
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

type Headers = Record<string, string | string[]>;

function passedOn(headers: IncomingHttpHeaders): Headers {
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
