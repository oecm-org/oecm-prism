import { cp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import type { PrismState, ViewerState } from '../packages/server/src/state.ts';
import { MODEL } from '../playwright.config.ts';

const EXAMPLE = resolve(
  process.env['OECM_TOOLS_DIR'] ?? '../oecm-tools',
  'packages/specification/examples/platform',
);

/** Changes of the example: each viewer shows the old text of one of them, and then the new one. */
const CHANGES = {
  component: { file: 'orders/oecm.yaml', from: 'Orders API', to: 'Orders service API' },
  http: { file: 'orders/oecm.yaml', from: 'Orders HTTP API', to: 'Ordering over HTTP' },
  events: { file: 'orders/oecm.yaml', from: 'Order events', to: 'News about orders' },
  type: { file: 'orders/contracts.yaml', from: 'A product in an order', to: 'One line of it' },
  step: { file: 'orders/oecm.yaml', from: 'stores the order', to: 'keeps the order' },
};
const VIEWERS: Record<string, { from: string; to: string }> = {
  'domain-map': CHANGES.component,
  likec4: CHANGES.component,
  structurizr: CHANGES.component,
  backstage: CHANGES.component,
  'swagger-ui': CHANGES.http,
  asyncapi: CHANGES.events,
  'graphql-voyager': CHANGES.type,
  bpmn: { from: 'stores the', to: 'keeps the' },
  // Marquez shows identifiers, which stay.
  marquez: { from: 'orders/orders-api', to: 'orders/orders-api' },
};

async function state(page: Page): Promise<PrismState> {
  return (await (await page.request.get('/api/state')).json()) as PrismState;
}

/** Waits until the model of the test was exported, and with `all`, until every viewer shows it. */
async function settled(page: Page, all = false): Promise<void> {
  await expect
    .poll(async () => {
      const { model, busy, viewers } = await state(page);
      const pending = viewers.filter(({ status }) => ['waiting', 'updating'].includes(status));
      return [model.name, model.status, busy, all ? pending.map(({ id }) => id) : []];
    })
    .toEqual([name, 'valid', false, []]);
}

const frame = (page: Page, title: string): FrameLocator =>
  page.frameLocator(`iframe[title="${title}"]`);

/** Opens a viewer from the menu, and waits until it shows its part of the example. */
async function open(page: Page, { id, title }: ViewerState): Promise<void> {
  await page.getByRole('navigation', { name: 'Viewers' }).getByText(title).click();
  await expect(page).toHaveURL(new RegExp(`/view/${id}$`));
  // Backstage asks who is there, and remembers it for as long as the browser does.
  if (id === 'backstage') await frame(page, title).getByRole('button', { name: 'Enter' }).click();
  await expect(frame(page, title).getByText(VIEWERS[id]!.from).first(), id).toBeAttached();
}

let run = 0;
let name = '';

test.beforeEach(async ({ page }) => {
  await cp(EXAMPLE, MODEL, { recursive: true, force: true });
  // A name of its own for each test, so that the state of the one before is not taken for it.
  name = `Example platform ${++run}`;
  const meta = await readFile(join(EXAMPLE, 'meta.yaml'), 'utf8');
  await writeFile(join(MODEL, 'meta.yaml'), meta.replace(/^name: .*/, `name: ${name}`));
  await settled(page);
});

test('opens every viewer from the menu', async ({ page }) => {
  await settled(page, true);
  await page.goto('/');
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByLabel('Versions')).toContainText(/domain-map \d+\.\d+/);
  for (const viewer of (await state(page)).viewers)
    if (viewer.status !== 'offline') await open(page, viewer);
});

test('shows a change of the model in every open viewer by itself', async ({ page }) => {
  await settled(page, true);
  await page.goto('/');
  // The viewers stay loaded behind the one that is shown.
  const viewers = (await state(page)).viewers.filter(({ status }) => status !== 'offline');
  for (const viewer of viewers) await open(page, viewer);
  for (const { file, from, to } of Object.values(CHANGES)) {
    const before = await readFile(join(MODEL, file), 'utf8');
    expect(before).toContain(from);
    await writeFile(join(MODEL, file), before.replaceAll(from, to));
  }
  await Promise.all(
    viewers
      .filter(({ follows }) => follows !== 'notice')
      .map(({ id, title }) =>
        expect(frame(page, title).getByText(VIEWERS[id]!.to).first(), id).toBeAttached(),
      ),
  );
  for (const { id, title } of viewers.filter(({ follows }) => follows === 'notice')) {
    await page.getByRole('navigation', { name: 'Viewers' }).getByText(title).click();
    await page.getByRole('button', { name: 'Load again' }).click();
    await expect(frame(page, title).getByText(VIEWERS[id]!.to).first(), id).toBeAttached();
  }
});

test('lists the errors of a model, and keeps the viewers', async ({ page }) => {
  await page.goto('/view/swagger-ui');
  const content = frame(page, 'Swagger UI');
  await expect(content.getByText('Orders HTTP API').first()).toBeVisible();

  const path = join(MODEL, 'oecm.yaml');
  const before = await readFile(path, 'utf8');
  await writeFile(path, before.replace('domain: commerce', 'domain: trade'));
  await expect(page.getByText('Shows the last valid model')).toBeVisible();
  await expect(content.getByText('Orders HTTP API').first()).toBeVisible();

  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'The model has errors' })).toBeVisible();
  await expect(page.getByText(/^oecm\.yaml:\d+:\d+$/).first()).toBeVisible();

  await writeFile(path, before);
  await expect(page.getByRole('heading', { name: 'The model has errors' })).toHaveCount(0);
});

test('shows and downloads the exported files', async ({ page }) => {
  await page.goto('/files/avro/orders/Order.avsc');
  await expect(page.getByText('"doc": "An order of a customer."')).toBeVisible();
  await page.getByRole('link', { name: 'DBML' }).click();
  await expect(page.getByRole('link', { name: 'dbdiagram.io' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('architecture.dbml');
});
