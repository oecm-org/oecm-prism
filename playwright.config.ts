import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// The journeys start the server on a copy of the example model, which they change. With PRISM_URL
// they use one that runs already, such as that of compose, whose model is then MODEL_DIR:
//   PRISM_URL=http://localhost:8080 MODEL_DIR=/tmp/model npx playwright test
const port = 8090;
const url = process.env['PRISM_URL'] ?? `http://localhost:${port}`;
export const MODEL = resolve(process.env['MODEL_DIR'] ?? '.prism/e2e/model');
mkdirSync(MODEL, { recursive: true });

export default defineConfig({
  testDir: 'e2e',
  // One server and one model, so one after the other.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  use: { baseURL: url, trace: 'retain-on-failure', actionTimeout: 30_000 },
  ...(process.env['PRISM_URL'] === undefined
    ? {
        webServer: {
          command: 'node packages/server/src/main.ts',
          url,
          env: {
            PRISM_PORT: String(port),
            PRISM_POLL_INTERVAL: '200',
            OECM_MODEL_DIR: MODEL,
            PRISM_EXPORTS_DIR: resolve('.prism/e2e/exports'),
          },
        },
      }
    : {}),
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
