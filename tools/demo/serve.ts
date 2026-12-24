// Serves the demo as GitHub Pages does: files, below the name of the repository.
//
//   node tools/demo/serve.ts <directory> [port]

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
export const PATH = '/oecm-prism-demo/';

const [directory = '.prism/demo', port = '8088'] = process.argv.slice(2);
const root = resolve(directory);
createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const file = join(root, path.slice(PATH.length));
  const found = path.startsWith(PATH) ? await stat(file).catch(() => undefined) : undefined;
  if (found?.isDirectory() && !path.endsWith('/')) {
    response.writeHead(301, { location: `${path}/` }).end();
    return;
  }
  const served = found?.isDirectory() ? join(file, 'index.html') : file;
  if (found === undefined || !(await stat(served).catch(() => undefined))?.isFile()) {
    response.writeHead(404).end('There is nothing here');
    return;
  }
  const type = TYPES[extname(served)] ?? 'application/octet-stream';
  response.writeHead(200, { 'content-type': type });
  createReadStream(served).pipe(response);
}).listen(Number(port), '127.0.0.1', () => {
  console.log(`${root} is at http://localhost:${port}${PATH}`);
});
