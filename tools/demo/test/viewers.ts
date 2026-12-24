import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Frame, type Page } from '@playwright/test';
import type { PrismState, ViewerState } from '../../../packages/server/src/state.ts';

export const DEMO = resolve(process.env['DEMO_DIR'] ?? '.prism/demo');
export const MODELS = readdirSync(resolve(DEMO, 'models'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name);

/** What each viewer shows once it has read its part of a model. */
export const SHOWN: Readonly<Record<string, string>> = {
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

export async function stateOf(page: Page, model: string): Promise<PrismState> {
  return (await (await page.request.get(`models/${model}/state.json`)).json()) as PrismState;
}

/** Opens a viewer in the portal, at one of its entries or at the first. */
export async function open(
  page: Page,
  model: string,
  { id, title }: ViewerState,
  entry?: string,
): Promise<Frame> {
  await page.goto('about:blank');
  await page.goto(
    `#/${model}/view/${id}${entry === undefined ? '' : `?entry=${encodeURIComponent(entry)}`}`,
  );
  const element = await page.locator(`iframe[title="${title}"]`).elementHandle();
  const frame = (await element!.contentFrame())!;
  await expect(frame.locator(SHOWN[id]!).first(), id).toBeAttached();
  return frame;
}
