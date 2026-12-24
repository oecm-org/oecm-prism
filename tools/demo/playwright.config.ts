import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// The journeys through a demo that was built: DEMO_DIR=<directory> npm run test:demo
const port = 8091;
const url = `http://localhost:${port}/oecm-prism-demo/`;
const directory = resolve(process.env['DEMO_DIR'] ?? '.prism/demo');

export default defineConfig({
  testDir: 'test',
  testMatch: '*.spec.ts',
  // They only read it.
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: { baseURL: url, trace: 'retain-on-failure' },
  webServer: {
    command: `node ${resolve(import.meta.dirname, 'serve.ts')} ${directory} ${port}`,
    url,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
