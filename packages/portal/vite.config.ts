import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const viewers = readdirSync(join(import.meta.dirname, 'viewers'))
  .map((name) => join(import.meta.dirname, 'viewers', name, 'index.html'))
  .filter((page) => existsSync(page));

/** The server that `npm run dev:portal` shows the state and the exports of. */
const server = `http://localhost:${process.env.PRISM_PORT ?? 8080}`;

/** The packages whose code is in the build; their licenses go with it. */
const BUNDLED = [
  '@asyncapi/react-component',
  '@dbml/parse',
  '@xyflow/react',
  'bpmn-js',
  'elkjs',
  'graphql-voyager',
  'react',
  'react-dom',
  'swagger-ui-dist',
];

function licenses(): Plugin {
  return {
    name: 'licenses',
    apply: 'build',
    generateBundle() {
      for (const name of BUNDLED) {
        const directory = join(import.meta.dirname, '../../node_modules', name);
        const files = readdirSync(directory).filter((file) => /^(licen[cs]e|notice)/i.test(file));
        if (files.length === 0) this.error(`${name} has no license file`);
        for (const file of files)
          this.emitFile({
            type: 'asset',
            fileName: `licenses/${name.replace('/', '-')}/${file}`,
            source: readFileSync(join(directory, file)),
          });
      }
    },
  };
}

// The demo has relative addresses, since it can be put below any path.
export default defineConfig(({ mode }) => ({
  root: import.meta.dirname,
  base: mode === 'demo' ? './' : '/',
  plugins: [react(), licenses()],
  build: {
    outDir: mode === 'demo' ? 'dist-demo' : 'dist',
    rolldownOptions: { input: [join(import.meta.dirname, 'index.html'), ...viewers] },
    // The bundles of the viewers are large; each loads only when it is opened.
    chunkSizeWarningLimit: 5000,
    assetsInlineLimit: 0,
  },
  server: {
    proxy: {
      '/api': server,
      '/exports': server,
      '/viewers/domain-map': server,
      '/viewers/likec4': server,
      '/viewers/archi': server,
    },
  },
}));
