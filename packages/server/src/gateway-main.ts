import { ConfigError, readHosts } from './config.ts';
import { createGateway, readRoutes, type Route } from './gateway.ts';

let routes: Route[];
try {
  routes = readRoutes();
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(error.message);
  process.exit(2);
}

const hosts = readHosts(process.env);
const servers = routes.map((route) => {
  const server = createGateway(route, hosts);
  server.on('error', (error) => {
    console.error(error.message);
    process.exit(1);
  });
  return server.listen(route.port, process.env['PRISM_LISTEN'] ?? '127.0.0.1', () =>
    console.log(`Port ${route.port} leads to ${route.target.origin}`),
  );
});

const stop = (): void => {
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
