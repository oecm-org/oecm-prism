import { announce } from './announce.ts';
import { ConfigError, readConfig, type Config } from './config.ts';
import { createHttpServer } from './http.ts';
import { Prism } from './prism.ts';

let config: Config;
try {
  config = readConfig();
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(error.message);
  process.exit(2);
}

const prism = new Prism(config);
const server = createHttpServer(prism, config);
server.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});
server.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : config.port;
  announce(prism.store, config.address ?? `http://localhost:${port}`);
});
await prism.start();

const stop = (): void => {
  prism.stop();
  server.close();
  server.closeAllConnections();
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
