import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type RequestListener } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { describe, expect, it, onTestFinished } from 'vitest';
import { ConfigError } from '../src/config.ts';
import { createGateway, readRoutes } from '../src/gateway.ts';
import { closedPolicy } from '../src/policy.ts';

async function listen(server: ReturnType<typeof createServer>): Promise<number> {
  await once(server.listen(0, '127.0.0.1'), 'listening');
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return (server.address() as AddressInfo).port;
}

/** Starts a service and a gateway to it, and says at which port the gateway is. */
async function gateway(service: RequestListener, closes = true) {
  const inside = createServer(service);
  const target = new URL(`http://127.0.0.1:${await listen(inside)}`);
  const port = await listen(createGateway({ port: 0, target, closes }, ['localhost']));
  return { port, inside };
}

/** A request with headers that fetch does not let a program set. */
function ask(
  port: number,
  { host = 'localhost', path = '/', method = 'GET', body = '', cookie = '', origin = '' } = {},
): Promise<{ status: number; headers: IncomingMessage['headers']; text: string }> {
  return new Promise((resolve, reject) => {
    const headers = { host, ...(cookie && { cookie }), ...(origin && { origin }) };
    request({ host: '127.0.0.1', port, path, method, headers }, (response) => {
      let text = '';
      response.setEncoding('utf8').on('data', (chunk: string) => (text += chunk));
      response.once('end', () =>
        resolve({ status: response.statusCode!, headers: response.headers, text }),
      );
    })
      .once('error', reject)
      .end(body);
  });
}

describe('the gateway', () => {
  it('passes requests and answers on', async () => {
    const { port } = await gateway((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.once('end', () => {
        response.writeHead(201, { 'set-cookie': ['a=1', 'b=2'], 'x-own': 'yes' });
        response.end(`${request.method} ${request.headers.host} ${request.url} ${body}`);
      });
    });
    const answer = await ask(port, { path: '/a?b=c%20d', method: 'POST', body: 'text' });
    expect(answer).toMatchObject({ status: 201, text: 'POST localhost /a?b=c%20d text' });
    expect(answer.headers).toMatchObject({ 'set-cookie': ['a=1', 'b=2'], 'x-own': 'yes' });
  });

  it('gives the pages of a service a policy, next to their own', async () => {
    const service: RequestListener = (request, response) => {
      if (request.url === '/own')
        response.setHeader('content-security-policy', "script-src 'self'");
      response.end();
    };
    const policy = async (port: number, path: string) =>
      (await ask(port, { path })).headers['content-security-policy'];
    const closing = await gateway(service);
    expect(await policy(closing.port, '/')).toBe(closedPolicy());
    expect(await policy(closing.port, '/own')).toBe(`script-src 'self', ${closedPolicy()}`);
    const prism = await gateway(service, false);
    expect(await policy(prism.port, '/')).toBeUndefined();
    expect(await policy(prism.port, '/own')).toBe("script-src 'self'");
  });

  it('answers only to the names of Prism', async () => {
    let asked = 0;
    const { port } = await gateway((_request, response) => {
      asked += 1;
      response.end('the model');
    });
    expect((await ask(port, { host: `localhost:${port}` })).text).toBe('the model');
    const other = await ask(port, { host: 'attacker.example.com' });
    expect(other.status).toBe(403);
    expect(other.text).not.toContain('the model');
    expect(asked).toBe(1);
  });

  it('leads only to its own service, whatever the request names', async () => {
    const { port } = await gateway((request, response) => response.end(request.url));
    const answer = await ask(port, { path: 'http://other.example.com/a' });
    expect(answer).toMatchObject({ status: 200, text: '/a' });
    // The request for a tunnel, which a proxy would open.
    const socket = connect(port, '127.0.0.1');
    socket.write('CONNECT other.example.com:443 HTTP/1.1\r\nHost: localhost\r\n\r\n');
    let text = '';
    socket.on('data', (chunk) => (text += chunk));
    await once(socket, 'close');
    expect(text).toBe('');
  });

  it('passes the parts of an answer on as they come', async () => {
    let finish = (): void => {};
    const { port } = await gateway((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: 1\n\n');
      finish = () => response.end();
    });
    const answer = await fetch(`http://localhost:${port}/`);
    const reader = answer.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: 1\n\n');
    finish();
    expect((await reader.read()).done).toBe(true);
  });

  it('ends the request to a service when the browser leaves', async () => {
    let left: Promise<unknown> = Promise.resolve();
    const { port } = await gateway((_request, response) => {
      left = once(response, 'close');
      response.write('first');
    });
    const controller = new AbortController();
    const answer = await fetch(`http://localhost:${port}/`, { signal: controller.signal });
    await answer.body!.getReader().read();
    controller.abort();
    await left;
  });

  it('opens WebSockets, also only under the names of Prism', async () => {
    const { port, inside } = await gateway((_request, response) => response.end());
    inside.on('upgrade', (_request, socket) => {
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: echo\r\nConnection: Upgrade\r\n\r\n',
      );
      socket.pipe(socket);
    });
    const open = async (host: string): Promise<string> => {
      const socket = connect(port, '127.0.0.1');
      socket.write(
        `GET / HTTP/1.1\r\nHost: ${host}\r\nUpgrade: echo\r\nConnection: Upgrade\r\n\r\n`,
      );
      let text = '';
      socket.on('data', (chunk) => {
        text += chunk;
        if (text.endsWith('\r\n\r\n')) socket.write('ping');
        if (text.endsWith('ping')) socket.end();
      });
      await once(socket, 'close');
      return text;
    };
    expect(await open('localhost')).toMatch(/^HTTP\/1\.1 101 .*\r\n\r\nping$/s);
    expect(await open('attacker.example.com')).toMatch(/^HTTP\/1\.1 403 /);
  });

  it('signs in to a service with an account, whatever session the browser names', async () => {
    let sessions = 0;
    let works = true;
    const service = createServer(async (request, response) => {
      if (request.url !== '/api/v1/auth/login') {
        response.writeHead(200, { 'set-cookie': 'session=other' });
        return response.end(request.headers.cookie);
      }
      let body = '';
      for await (const chunk of request) body += chunk;
      expect(JSON.parse(body)).toEqual({ email: 'reader', password: 'secret' });
      sessions += 1;
      response.writeHead(works ? 200 : 401, { 'set-cookie': `session=${sessions}; HttpOnly` });
      response.end('{}');
    });
    const target = new URL(`http://127.0.0.1:${await listen(service)}`);
    const account = { name: 'reader', password: 'secret' };
    const port = await listen(
      createGateway({ port: 0, target, closes: true, account }, ['localhost']),
    );
    const pages = await Promise.all(['/a', '/b'].map((path) => ask(port, { path })));
    expect(pages.map(({ text }) => text)).toEqual(['session=1', 'session=1']);
    const forged = await ask(port, { path: '/c', cookie: 'session=admin' });
    expect(forged.text).toBe('session=1');
    expect(forged.headers['set-cookie']).toBeUndefined();
    // The page itself, loaded again.
    expect((await ask(port)).text).toBe('session=2');

    // Of what the pages send, only a view that is saved gets there.
    const views = '/api/v1/workspaces/w1/saved-views';
    const change = async (path: string, method = 'POST', origin = 'http://localhost') =>
      (await ask(port, { path, method, origin })).status;
    expect(await change(views)).toBe(200);
    expect(await change(`${views}/v1`, 'DELETE')).toBe(200);
    expect(await change(views, 'POST', 'http://other.example.com')).toBe(403);
    expect(await change(views, 'POST', '')).toBe(403);
    expect(await change('/api/v1/workspaces/w1', 'DELETE')).toBe(403);
    expect(await change('/api/v1/workspaces/w1/import')).toBe(403);
    expect(await change('/api/v1/workspaces/w1/saved-views/../import')).toBe(403);

    works = false;
    expect((await ask(port)).status).toBe(502);
    works = true;
    expect((await ask(port, { path: '/a' })).text).toBe('session=4');
  });

  it('says so when a service does not run', async () => {
    const stopped = createServer();
    const target = new URL(`http://127.0.0.1:${await listen(stopped)}`);
    stopped.close();
    const port = await listen(createGateway({ port: 0, target, closes: true }, ['localhost']));
    expect(await ask(port)).toMatchObject({ status: 502, text: expect.stringContaining('answer') });
  });
});

describe('readRoutes', () => {
  it('reads the ports and where they lead', () => {
    const routes = readRoutes({
      GATEWAY_PRISM: '8080=http://prism:8080',
      GATEWAY_SERVICES: ' 8081=http://structurizr:8080\n8082=http://marquez:3000 ',
    });
    expect(routes.map(({ port, target, closes }) => [port, target.host, closes])).toEqual([
      [8080, 'prism:8080', false],
      [8081, 'structurizr:8080', true],
      [8082, 'marquez:3000', true],
    ]);
  });

  it('gives a route the account of its port', () => {
    const [, archipulse, marquez] = readRoutes({
      GATEWAY_PRISM: '8080=http://prism:8080',
      GATEWAY_SERVICES: '8084=http://archipulse:8080 8082=http://marquez:3000',
      GATEWAY_ACCOUNTS: '8084=reader:secret',
    });
    expect(archipulse!.account).toEqual({ name: 'reader', password: 'secret' });
    expect(marquez!.account).toBeUndefined();
  });

  it('names the variable that is wrong', () => {
    expect(() => readRoutes({})).toThrow(ConfigError);
    expect(() => readRoutes({ GATEWAY_PRISM: 'http://prism:8080' })).toThrow('GATEWAY_PRISM');
    expect(() =>
      readRoutes({ GATEWAY_PRISM: '80=http://prism', GATEWAY_SERVICES: '81=marquez' }),
    ).toThrow('GATEWAY_SERVICES');
    for (const account of ['81=reader:reader', '80=reader', 'reader:reader'])
      expect(() =>
        readRoutes({ GATEWAY_PRISM: '80=http://prism', GATEWAY_ACCOUNTS: account }),
      ).toThrow('GATEWAY_ACCOUNTS');
  });
});
