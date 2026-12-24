import { once } from 'node:events';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
  table: {
    file: 'orders/data.yaml',
    from: 'One row for each order.',
    to: 'A row for every order.',
  },
  step: { file: 'orders/oecm.yaml', from: 'stores the order', to: 'keeps the order' },
};
const VIEWERS: Record<string, { from: string; to: string }> = {
  'domain-map': CHANGES.component,
  likec4: CHANGES.component,
  structurizr: CHANGES.component,
  archipulse: CHANGES.component,
  archi: CHANGES.component,
  backstage: CHANGES.component,
  'swagger-ui': CHANGES.http,
  asyncapi: CHANGES.events,
  'graphql-voyager': CHANGES.type,
  bpmn: { from: 'stores the', to: 'keeps the' },
  dbml: CHANGES.table,
  // Marquez shows identifiers, which stay.
  marquez: { from: 'orders/orders-api', to: 'orders/orders-api' },
};

async function state(page: Page): Promise<PrismState> {
  return (await (await page.request.get('/api/state')).json()) as PrismState;
}

/** Waits until the model of the test was exported, and with `all`, until every viewer shows it. */
async function settled(page: Page, all = false, shown = name): Promise<void> {
  await expect
    .poll(
      async () => {
        const { model, busy, viewers } = await state(page);
        const pending = viewers.filter(({ status }) => ['waiting', 'updating'].includes(status));
        return [model.name, model.status, busy, all ? pending.map(({ id }) => id) : []];
      },
      // The sites are built with other programs, which take their time.
      { timeout: all ? 90_000 : 30_000 },
    )
    .toEqual([shown, 'valid', false, []]);
}

const frame = (page: Page, title: string): FrameLocator =>
  page.frameLocator(`iframe[title="${title}"]`);

/** Opens the list of the viewers in the header of the page that is shown. */
const openList = (page: Page): Promise<void> =>
  page.getByRole('heading', { level: 1 }).getByRole('button').click();

/** Clicks the tile of a viewer, or its line in the list. The name of one can begin that of another. */
const choose = (page: Page, title: string): Promise<void> =>
  page
    .getByRole('navigation', { name: 'Viewers' })
    .getByText(new RegExp(`^${title}\\b`))
    .click();

/** Opens a viewer from its tile or from the list, and waits until it shows its part of the example. */
async function open(page: Page, { id, title }: ViewerState): Promise<void> {
  await choose(page, title);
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

test('opens every viewer from its tile', async ({ page }) => {
  await settled(page, true);
  await page.goto('/');
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByLabel('Versions')).toContainText(/domain-map \d+\.\d+/);
  for (const viewer of (await state(page)).viewers) {
    if (viewer.status === 'offline') continue;
    await open(page, viewer);
    await page.getByRole('link', { name: 'Back to all views' }).click();
  }
});

test('keeps what the viewers show in the browser', async ({ page }) => {
  await settled(page, true);
  // Another server, which counts what reaches it.
  const reached: string[] = [];
  const other = createServer((request, response) => {
    reached.push(`${request.method} ${request.url}`);
    response.setHeader('access-control-allow-origin', '*').end();
  });
  await once(other.listen(0, '127.0.0.1'), 'listening');
  const address = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
  // What the viewers ask of other servers by themselves, such as a font.
  const asked: string[] = [];
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (/^(http|ws)/.test(protocol) && hostname !== 'localhost') asked.push(request.url());
  });

  await page.goto('/');
  for (const viewer of (await state(page)).viewers) {
    if (viewer.status === 'offline') continue;
    await open(page, viewer);
    await frame(page, viewer.title)
      .locator('body')
      .evaluate(async (_body, url) => {
        navigator.sendBeacon(`${url}/beacon`, 'model');
        new Image().src = `${url}/picture?model`;
        await fetch(`${url}/fetch`, { method: 'POST', body: 'model' }).catch(() => {});
      }, `${address}/${viewer.id}`);
    await page.getByRole('link', { name: 'Back to all views' }).click();
  }
  // The portal does not let the frame leave for another server either.
  await page.goto('/view/bpmn');
  const body = frame(page, 'bpmn.io').locator('body');
  await expect(body).toContainText(VIEWERS['bpmn']!.from);
  await body.evaluate((_body, url) => location.assign(url), `${address}/leave?model`);
  await expect(body).not.toContainText(VIEWERS['bpmn']!.from);

  // Without a policy, a request does arrive.
  await (await page.context().newPage()).goto(`${address}/check`);
  expect(reached.filter((request) => !request.includes('favicon'))).toEqual(['GET /check']);
  // The viewers did not even try, since they have all that they need.
  expect(asked.filter((url) => !url.startsWith(address))).toEqual([]);
  other.close();
});

test('shows an example in every viewer, and then the model again', async ({ page }) => {
  await settled(page, true);
  await page.goto('/');
  // Open before the change, so that it has to leave the model that it shows.
  await open(
    page,
    (await state(page)).viewers.find(({ id }) => id === 'swagger-ui')!,
  );
  await page.getByRole('link', { name: 'Back to all views' }).click();

  const models = page.getByRole('combobox', { name: 'Model' });
  await models.selectOption({ label: 'Online grocery' });
  await expect(page.getByRole('heading', { name: 'Online grocery', level: 1 })).toBeVisible();
  await settled(page, true, 'Online grocery (demo)');
  for (const { status, title } of (await state(page)).viewers)
    expect(['ready', 'offline'], title).toContain(status);
  await page.getByRole('link', { name: 'Swagger UI' }).click();
  await expect(frame(page, 'Swagger UI').getByText('Catalog API').first()).toBeAttached();
  await openList(page);
  await page.getByRole('dialog').getByRole('link', { name: 'DomainMap' }).click();
  await expect(frame(page, 'DomainMap').getByText('Order service').first()).toBeAttached();
  await page.getByRole('link', { name: 'Back to all views' }).click();
  const backstage = (await state(page)).viewers.find(({ id }) => id === 'backstage');
  if (backstage?.status === 'ready') {
    await page.getByRole('link', { name: 'Backstage' }).click();
    const catalog = frame(page, 'Backstage');
    await catalog.getByRole('button', { name: 'Enter' }).click();
    await expect(catalog.getByText('Catalog service').first()).toBeVisible();
    // The model from before has left the catalog.
    await expect(catalog.getByText(VIEWERS['backstage']!.from)).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to all views' }).click();
  }

  await models.selectOption({ label: 'Your model' });
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await settled(page, true);
});

test('changes the viewer from the list in the header', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Swagger UI' }).click();
  await openList(page);
  const list = page.getByRole('dialog', { name: 'Change the view' });
  await expect(list.getByRole('link', { name: 'Swagger UI' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();

  await openList(page);
  await list.getByRole('link', { name: 'AsyncAPI' }).click();
  await expect(page).toHaveURL(/\/view\/asyncapi$/);
  await expect(page.getByRole('heading', { name: 'AsyncAPI', level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The list closes with the page that it belongs to, and does not hold up the one before.
  await openList(page);
  await page.goBack();
  await page.getByRole('link', { name: 'Back to all views' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
});

test('shows what is known of a column, and the columns that it relates to', async ({ page }) => {
  await page.goto('/view/dbml');
  const diagram = frame(page, 'DBML');
  const column = (table: string, name: string) =>
    diagram
      .getByRole('region', { name: `Table ${table}` })
      .getByRole('listitem')
      .filter({ hasText: name });
  await column('order_items', 'order_id').hover();
  await expect(diagram.getByText('Refers to orders.id')).toBeVisible();
  await expect(column('orders', 'idbigint')).toHaveAttribute('data-lit');
  // The details leave the other end of the line in sight.
  const [details, other] = [
    (await diagram.getByText('Refers to orders.id').boundingBox())!,
    (await column('orders', 'idbigint').boundingBox())!,
  ];
  expect(details.x + details.width < other.x || details.y > other.y + other.height).toBe(true);
  await expect(column('orders', 'customer_ref').first()).not.toHaveAttribute('data-lit');
  // The keyboard gets there as well.
  await column('orders', 'total').focus();
  await expect(diagram.getByText('Check total >= 0')).toBeVisible();
  await expect(diagram.getByText('Refers to orders.id')).toHaveCount(0);
});

test('shows a change of the model in every open viewer by itself', async ({ page }) => {
  await settled(page, true);
  await page.goto('/');
  // The viewers stay loaded behind the one that is shown.
  const viewers = (await state(page)).viewers.filter(({ status }) => status !== 'offline');
  for (const [index, viewer] of viewers.entries()) {
    if (index > 0) await openList(page);
    await open(page, viewer);
  }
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
    await openList(page);
    await choose(page, title);
    await page.getByRole('button', { name: 'Load again' }).click();
    await expect(frame(page, title).getByText(VIEWERS[id]!.to).first(), id).toBeAttached();
  }
});

test('keeps the views that are saved in ArchiPulse', async ({ page }) => {
  await settled(page, true);
  const archipulse = (await state(page)).viewers.find(({ id }) => id === 'archipulse');
  test.skip(archipulse?.status !== 'ready', 'ArchiPulse does not run');
  await page.goto('/view/archipulse');
  const content = frame(page, 'ArchiPulse');
  const button = (name: string) => content.getByRole('button', { name });
  const { file, from, to } = CHANGES.component;
  // An application that is chosen is listed once more, with a button that lets it go.
  const chosen = (application: string) =>
    content
      .getByText(application, { exact: true })
      .locator('xpath=..')
      .filter({ hasText: '×' })
      .first();
  await button('Dependency Graph').click();
  await button(from).click();
  await expect(chosen(from)).toBeVisible();
  const view = `Around orders ${Date.now()}`;
  await button('Save view').click();
  await content.getByLabel('Name').fill(view);
  await content.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(content.getByRole('heading', { name: view })).toBeVisible();

  // A change of the model gives ArchiPulse a new workspace.
  const before = await readFile(join(MODEL, file), 'utf8');
  await writeFile(join(MODEL, file), before.replaceAll(from, to));
  await expect(content.getByText(to).first()).toBeVisible();
  await button('Saved Views').click();
  await content.getByText(view).click();
  await expect(chosen(to)).toBeVisible();
});

test('lists the errors of a model, and keeps the viewers', async ({ page }) => {
  await page.goto('/view/swagger-ui');
  const content = frame(page, 'Swagger UI');
  await expect(content.getByText('Orders HTTP API').first()).toBeVisible();

  const path = join(MODEL, 'oecm.yaml');
  const before = await readFile(path, 'utf8');
  await writeFile(path, before.replace('domain: commerce', 'domain: trade'));
  await expect(content.getByText('Orders HTTP API').first()).toBeVisible();

  await page.getByRole('link', { name: 'Last valid model' }).click();
  await expect(page.getByText(/^\d+ errors?, showing the last valid model$/)).toBeVisible();
  await expect(page.getByText(/^oecm\.yaml:\d+:\d+$/).first()).toBeVisible();

  await writeFile(path, before);
  await expect(page.getByText('Up to date')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Problems of the model' })).toHaveCount(0);
});

test('shows and downloads the exported files', async ({ page }) => {
  await page.goto('/files/avro/orders/Order.avsc');
  await expect(page.getByText('"doc": "An order of a customer."')).toBeVisible();
  await page.getByRole('link', { name: 'All formats' }).click();
  await page.getByRole('link', { name: 'ArchiMate' }).click();
  await expect(page.getByRole('link', { name: 'Archi', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('model.xml');
});
