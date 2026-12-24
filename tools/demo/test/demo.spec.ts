import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Frame, type Page } from '@playwright/test';
import type { PrismState, ViewerState } from '../../../packages/server/src/state.ts';

const DEMO = resolve(process.env['DEMO_DIR'] ?? '.prism/demo');
const MODELS = readdirSync(resolve(DEMO, 'models'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name);

/** What each viewer shows once it has read its part of a model. */
const SHOWN: Readonly<Record<string, string>> = {
  'domain-map': 'h1',
  likec4: 'text=Landscape',
  structurizr: '.joint-element',
  archipulse: 'text=Landscape by Domain',
  archi: '.tree-folder',
  'swagger-ui': '.info .title',
  asyncapi: 'text=Operations',
  'graphql-voyager': 'text=Type List',
  bpmn: '.djs-element',
  dbml: '.react-flow__node',
  marquez: 'text=Table Level',
  backstage: 'text=/All Components \\(\\d+\\)/',
};

/** Collects what is asked of another server, is missing, or fails. */
function watch(page: Page): string[] {
  const wrong: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/^(http|ws)/.test(url) && !url.includes('/oecm-prism-demo/')) wrong.push(`asked ${url}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) wrong.push(`${response.status()} ${response.url()}`);
  });
  page.on('pageerror', (error) => wrong.push(error.message));
  page.on('console', (message) => {
    if (message.text().startsWith('Not in the demo')) wrong.push(message.text());
  });
  return wrong;
}

async function stateOf(page: Page, model: string): Promise<PrismState> {
  return (await (await page.request.get(`models/${model}/state.json`)).json()) as PrismState;
}

async function open(page: Page, model: string, { id, title }: ViewerState): Promise<Frame> {
  await page.goto(`#/${model}/view/${id}`);
  const element = await page.locator(`iframe[title="${title}"]`).elementHandle();
  const frame = (await element!.contentFrame())!;
  await expect(frame.locator(SHOWN[id]!).first(), id).toBeAttached();
  return frame;
}

for (const model of MODELS)
  test(`shows ${model} in every viewer`, async ({ page }) => {
    const wrong = watch(page);
    const { viewers } = await stateOf(page, model);
    expect(viewers.map(({ id }) => id).sort()).toEqual(Object.keys(SHOWN).sort());
    for (const viewer of viewers.filter(({ status }) => status !== 'empty'))
      await open(page, model, viewer);
    expect(wrong).toEqual([]);
  });

test('changes the model, and keeps it in the address', async ({ page }) => {
  const wrong = watch(page);
  await page.goto('');
  await expect(page).toHaveURL(new RegExp(`#/${MODELS.join('|')}/$`));
  await page.getByLabel('Model').selectOption({ label: 'Town library' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Town library (demo)');
  await page.getByRole('navigation', { name: 'Viewers' }).getByText('bpmn.io').click();
  await expect(page).toHaveURL(/#\/library\/view\/bpmn$/);
  await page.reload();
  await expect(
    page.frameLocator('iframe[title="bpmn.io"]').locator('.djs-element').first(),
  ).toBeAttached();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Town library (demo)' })).toBeVisible();

  await page.getByRole('link', { name: 'Files' }).first().click();
  await page.getByRole('link', { name: /^ArchiMate/ }).click();
  await expect(page.locator('pre')).toContainText('<model');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('model.xml');
  expect(wrong).toEqual([]);
});

test('has the pages of ArchiPulse', async ({ page }) => {
  const wrong = watch(page);
  const { viewers } = await stateOf(page, 'wallet');
  const frame = await open(
    page,
    'wallet',
    viewers.find(({ id }) => id === 'archipulse')!,
  );
  const menu = frame.locator('aside').getByRole('button');
  // The last one takes a file.
  const pages = (await menu.count()) - 1;
  expect(pages).toBeGreaterThan(12);
  for (let index = 0; index < pages; index++) {
    await menu.nth(index).click();
    await frame.waitForTimeout(300);
  }
  await menu.filter({ hasText: 'Diagram List' }).click();
  await frame.getByText('Flow: Book a journal entry').click();
  await expect(frame.locator('.svelte-flow__node').getByText('Ledger service')).toBeVisible();
  await menu.filter({ hasText: 'Landscape by Domain' }).click();
  await frame.getByText('Ledger service').first().click();
  await expect(frame.getByText('Interfaces (4)')).toBeVisible();
  expect(wrong).toEqual([]);
});

test('has the jobs and datasets of Marquez', async ({ page }) => {
  const wrong = watch(page);
  const { viewers } = await stateOf(page, 'wallet');
  const frame = await open(
    page,
    'wallet',
    viewers.find(({ id }) => id === 'marquez')!,
  );
  for (const [path, text] of [
    ['/', 'ledger-service'],
    ['/jobs', 'ledger-service'],
    ['/datasets', 'ledger-store'],
    ['/events', 'No events'],
  ]) {
    await frame.evaluate((hash) => void (location.hash = hash), path!);
    await expect(frame.getByText(text!).first(), path).toBeVisible();
  }
  expect(wrong).toEqual([]);
});

test('has the entities of Backstage', async ({ page }) => {
  const wrong = watch(page);
  const { viewers } = await stateOf(page, 'wallet');
  const frame = await open(
    page,
    'wallet',
    viewers.find(({ id }) => id === 'backstage')!,
  );
  await frame.getByRole('link', { name: 'Ledger service' }).first().click();
  await expect(frame.getByText('Books every money movement').first()).toBeVisible();
  await expect(frame.getByText('Accounting team').first()).toBeVisible();
  expect(wrong).toEqual([]);
});
