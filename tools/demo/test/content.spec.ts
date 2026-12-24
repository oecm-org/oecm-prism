// What the pages of the viewers say, next to what the model says. A viewer that opens can still
// show the wrong thing, or half of it, and nobody knows all of these viewers well enough to notice.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Frame, type Page } from '@playwright/test';
import { parse } from 'yaml';
import type { ViewerState } from '../../../packages/server/src/state.ts';
import { DEMO, MODELS, open, stateOf } from './viewers.ts';

type Entities<Entity> = Record<string, Entity>;
interface Named {
  name?: string;
}
interface Column {
  name: string;
}
interface Technology extends Named {
  version?: string;
}
interface Step {
  kind: string;
  interaction?: string;
  performer?: string;
  [member: string]: unknown;
}
/** The parts of the normalized model that the checks read. */
interface Model {
  systems?: Entities<Named>;
  components: Entities<Named & { technologies?: Technology[]; owner?: string }>;
  resources: Entities<Named & { technologies?: Technology[] }>;
  environments: Entities<Named>;
  deployments: Entities<{ component?: string; environment?: string; resources?: string[] }>;
  documents: Entities<Named & { format?: string; content?: string }>;
  dataStores: Entities<Named>;
  tables: Entities<Named & { schema?: string; store: string; columns?: Column[] }>;
  dataSnapshots?: Entities<{ tables?: Array<{ table: string; columns?: Column[] }> }>;
  interactions: Entities<{ source: string; target: string; dataAccess?: unknown[] }>;
  relationships?: Entities<{ type: string; source: string; target: string }>;
  flows: Entities<Named & { steps?: Step[] }>;
}

interface Place {
  page: Page;
  frame: Frame;
  model: Model;
  viewer: ViewerState;
  /** Opens another entry of the same viewer. */
  show(path: string): Promise<Frame>;
}

const modelOf = (name: string): Model =>
  JSON.parse(
    readFileSync(resolve(DEMO, 'models', name, 'exports/oecm/oecm.json'), 'utf8'),
  ) as Model;

const names = (entities: Entities<Named> | undefined): string[] =>
  Object.entries(entities ?? {}).map(([id, { name }]) => name ?? id);
const technology = ({ name, version }: Technology): string =>
  version === undefined ? name! : `${name} ${version}`;
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();
/** Which of the values a text does not have. */
const missing = (text: string, values: string[]): string[] =>
  values.filter((value) => !text.includes(value));
/** The contracts of a format, in the order of the entries of its viewer. */
const contracts = ({ documents }: Model, format: string): Array<[string, string]> =>
  Object.entries(documents).flatMap(([id, document]) =>
    document.format === format && document.content !== undefined ? [[id, document.content]] : [],
  );
const textOf = (frame: Frame): Promise<string> => frame.evaluate(() => document.body.innerText);

/** Every step of a flow, with those of its branches. */
function stepsOf(value: unknown): Step[] {
  if (Array.isArray(value)) return value.flatMap(stepsOf);
  if (typeof value !== 'object' || value === null) return [];
  const own = 'kind' in value && 'id' in value ? [value as Step] : [];
  return [...own, ...Object.values(value).flatMap(stepsOf)];
}

/** Goes to another page of a viewer whose addresses are behind the "#". */
const go = (frame: Frame, hash: string): Promise<void> =>
  frame.evaluate((value) => void (location.hash = value), hash);

const CHECKS: Record<string, (place: Place) => Promise<void>> = {
  /** Lists every component, with its technologies. */
  async 'domain-map'({ frame, model }) {
    await go(frame, '/inventory');
    await expect
      .poll(async () => missing(await textOf(frame), names(model.components)))
      .toEqual([]);
  },

  /** Has a diagram around each component that something is connected to, and one for each flow. */
  async likec4({ frame, model }) {
    const connected = Object.values(model.interactions).flatMap(({ source, target }) => [
      source,
      target,
    ]);
    const components = Object.keys(model.components).filter((id) => connected.includes(id));
    const wanted = [
      ...components.map((id) => `component_${id}`),
      ...Object.keys(model.flows).map((id) => `flow_${id}`),
    ].map((id) => `/view/${id.replaceAll('-', '_')}/`);
    const links = async (): Promise<string> =>
      frame.evaluate(() =>
        [...document.querySelectorAll('a')].map((link) => link.getAttribute('href')).join('\n'),
      );
    await expect.poll(async () => missing(await links(), wanted)).toEqual([]);
  },

  /** Has every deployment of an environment in its diagram, inside what it runs on. */
  async structurizr({ frame, model }) {
    const views = await frame.evaluate(() => {
      const { workspace } = (window as never as { structurizr: { workspace: any } }).structurizr;
      return (workspace.getViews() as any[])
        .filter(({ type }) => type === 'Deployment')
        .map(({ environment, elements }) => ({
          environment: environment as string,
          instances: (elements as any[])
            .map(({ id }) => workspace.findElementById(id))
            .filter(({ type }) => type.endsWith('Instance')).length,
        }));
    });
    for (const { environment, instances } of views) {
      const id = Object.entries(model.environments).find(
        ([, { name }]) => name === environment,
      )![0];
      const deployed = Object.values(model.deployments)
        .filter((deployment) => deployment.environment === id)
        .flatMap(({ resources = [] }) => resources);
      expect(instances, environment).toBe(deployed.length);
    }
    const text = await frame.evaluate(() =>
      JSON.stringify(
        (window as never as { structurizr: { workspace: any } }).structurizr.workspace.model,
      ),
    );
    expect(missing(text, [...names(model.systems), ...names(model.components)])).toEqual([]);
  },

  /** Says which technologies each application uses, and what runs where. */
  async archipulse({ frame, model }) {
    const known = sorted(
      [model.components, model.resources].flatMap((entities) =>
        Object.values(entities).flatMap(({ technologies = [] }) => technologies.map(technology)),
      ),
    );
    await frame.getByRole('button', { name: 'Technology Stack' }).click();
    await expect(frame.getByRole('table')).toBeVisible();
    const [head, ...rows] = await frame
      .getByRole('row')
      .evaluateAll((all) =>
        all.map((row) =>
          [...row.children].map((cell) => (cell.querySelector('div') ?? cell).textContent!.trim()),
        ),
      );
    // Nothing but technologies and what they run on: no contracts and no deployments.
    const columns = head!.slice(1);
    expect(columns.filter((name) => ![...known, ...names(model.resources)].includes(name))).toEqual(
      [],
    );
    expect(missing(columns.join('\n'), known)).toEqual([]);
    const used = new Map(
      rows.map(([name, ...cells]) => [
        name,
        sorted(columns.filter((column, index) => cells[index] === '●' && known.includes(column))),
      ]),
    );
    for (const { name, technologies = [] } of Object.values(model.components))
      expect(used.get(name!), name).toEqual(sorted(technologies.map(technology)));

    // The catalogue has the same the other way round.
    await frame.getByRole('button', { name: 'Technology Catalogue' }).click();
    for (const { name, technologies = [] } of Object.values(model.components).slice(0, 5))
      for (const one of technologies)
        await expect(
          frame.getByRole('row').filter({
            has: frame.getByRole('cell', { name: technology(one), exact: true }),
          }),
          technology(one),
        ).toContainText(name!);
    await frame.getByRole('button', { name: 'Application Catalogue' }).click();
    const applications = [...names(model.systems), ...names(model.components)];
    await expect.poll(async () => missing(await textOf(frame), applications)).toEqual([]);
  },

  /** Has every entity in the tree, and says of a component what serves it. */
  async archi({ frame, model }) {
    const tree = await frame.evaluate(() =>
      [...document.querySelectorAll('.tree-element')]
        .map(({ textContent }) => textContent!.trim())
        .join('\n'),
    );
    const { systems, components, resources, documents, flows } = model;
    for (const entities of [systems, components, resources, documents, flows])
      expect(missing(tree, names(entities))).toEqual([]);
    expect(
      missing(
        tree,
        Object.values(components).flatMap(({ technologies = [] }) => technologies.map(technology)),
      ),
    ).toEqual([]);
  },

  /** Has every component, and every contract that the model holds, as an API. */
  async backstage({ frame, model }) {
    const count = Object.keys(model.components).length;
    await expect(frame.getByText(`All Components (${count})`)).toBeVisible();
    const formats = ['openapi', 'asyncapi', 'graphql', 'protobuf', 'grpc'];
    const apis = formats.flatMap((format) => contracts(model, format)).length;
    await go(frame, '/api-docs');
    await expect(frame.getByText(new RegExp(`^All APIs \\(${apis}\\)$`, 'i'))).toBeVisible();
    const [id, component] = Object.entries(model.components).find(
      ([, { technologies = [] }]) => technologies.length > 0,
    )!;
    await go(frame, `/catalog/default/component/${id}`);
    await expect(frame.getByRole('heading', { name: component.name! })).toBeVisible();
    for (const { name } of component.technologies!)
      await expect(
        frame
          .getByText(name!.toLowerCase().replace(/[^a-z0-9:+#]+/g, '-'), { exact: true })
          .first(),
      ).toBeVisible();
  },

  /** Lists every operation of a contract. */
  async 'swagger-ui'({ viewer, model, show }) {
    const all = contracts(model, 'openapi');
    expect(viewer.entries).toHaveLength(all.length);
    for (const [id, content] of all.slice(0, 5)) {
      const { info, paths } = parse(content) as {
        info: { title: string };
        paths: Record<string, Record<string, unknown>>;
      };
      const operations = Object.values(paths).flatMap((path) =>
        Object.keys(path).filter((key) => /^(get|put|post|delete|patch|head|options)$/.test(key)),
      );
      const frame = await show(viewer.entries.find(({ path }) => path.includes(`/${id}.`))!.path);
      await expect(frame.locator('.info .title')).toContainText(info.title);
      await expect(frame.locator('.opblock'), id).toHaveCount(operations.length);
    }
  },

  /** Lists every operation and message of a contract. */
  async asyncapi({ viewer, model, show }) {
    const all = contracts(model, 'asyncapi');
    expect(viewer.entries).toHaveLength(all.length);
    for (const [id, content] of all.slice(0, 5)) {
      const { operations } = parse(content) as { operations: Record<string, unknown> };
      const frame = await show(viewer.entries.find(({ path }) => path.includes(`/${id}.`))!.path);
      await expect
        .poll(async () => missing(await textOf(frame), Object.keys(operations)), id)
        .toEqual([]);
    }
  },

  /** Has every type of the schema that is not an input, of what is read and of what is changed. */
  async 'graphql-voyager'({ frame, model }) {
    const types = [...contracts(model, 'graphql')[0]![1].matchAll(/^type (\w+)/gm)].map(
      ([, name]) => name!,
    );
    expect(types.length).toBeGreaterThan(2);
    const read = await textOf(frame);
    if (types.includes('Mutation')) {
      await frame.getByRole('combobox').click();
      await frame.getByRole('option', { name: 'Mutation' }).click();
    }
    await expect.poll(async () => missing(read + (await textOf(frame)), types)).toEqual([]);
  },

  /** Says who does each step of a flow, and with whom. */
  async bpmn({ viewer, model, show }) {
    expect(viewer.entries).toHaveLength(Object.keys(model.flows).length);
    const nameOf = (id: string): string =>
      (model.components[id] ?? model.systems?.[id] ?? {}).name ?? '';
    for (const [id, flow] of Object.entries(model.flows)) {
      const frame = await show(viewer.entries.find(({ path }) => path.includes(`/${id}.`))!.path);
      const wanted = stepsOf(flow.steps).flatMap(({ interaction, performer }) => {
        const { source, target } = model.interactions[interaction!] ?? {};
        return [source, target, performer].flatMap((end) =>
          end === undefined ? [] : [nameOf(end)],
        );
      });
      expect(wanted.length, id).toBeGreaterThan(0);
      await expect
        .poll(async () => {
          const labels = await frame.locator('.performer').allTextContents();
          return missing(labels.join('\n'), wanted);
        }, id)
        .toEqual([]);
    }
  },

  /** Has every table of a store, or of a snapshot of one, with all of its columns. */
  async dbml({ viewer, model, show }) {
    const files = new Map<string, Array<{ table: string; columns?: Column[] }>>();
    for (const [table, { store, columns }] of Object.entries(model.tables))
      files.set(store, [...(files.get(store) ?? []), { table, columns }]);
    for (const [id, { tables = [] }] of Object.entries(model.dataSnapshots ?? {}))
      files.set(id, tables);
    for (const { label, path } of viewer.entries.slice(0, 5)) {
      const tables = files.get(label.replace(/\.dbml$/, ''))!;
      const frame = await show(path);
      await expect(frame.getByRole('region', { name: /^Table / }), label).toHaveCount(
        tables.length,
      );
      for (const { table, columns = [] } of tables) {
        const { schema, name } = model.tables[table]!;
        const title = `Table ${schema === undefined ? '' : `${schema}.`}${name}`;
        const text = await frame.getByRole('region', { name: title, exact: true }).textContent();
        expect(columns.length, title).toBeGreaterThan(0);
        expect(
          missing(
            text!,
            columns.map((column) => column.name),
          ),
        ).toEqual([]);
      }
    }
  },

  /** Lists every store and table, and every component that reads or writes one. */
  async marquez({ frame, model }) {
    const datasets = Object.keys(model.tables).length + Object.keys(model.dataStores).length;
    await go(frame, '/datasets');
    await expect(frame.getByText(`${datasets} total`)).toBeVisible();
    const jobs = new Set([
      ...Object.values(model.interactions).flatMap(({ source, dataAccess = [] }) =>
        dataAccess.length > 0 ? [source] : [],
      ),
      ...Object.values(model.relationships ?? {}).flatMap(({ type, source }) =>
        /^(reads|writes)$/.test(type) ? [source] : [],
      ),
    ]);
    await go(frame, '/jobs');
    await expect(frame.getByText(`${jobs.size} total`)).toBeVisible();
    await expect(frame.getByText('1970')).toHaveCount(0);
  },
};

for (const name of MODELS)
  for (const [id, check] of Object.entries(CHECKS))
    test(`${id} says what the model ${name} says`, async ({ page }) => {
      const viewer = (await stateOf(page, name)).viewers.find((one) => one.id === id)!;
      const model = modelOf(name);
      if (viewer.status === 'empty') {
        const format = { asyncapi: 'asyncapi', 'graphql-voyager': 'graphql' }[id];
        expect(format, id).toBeDefined();
        expect(contracts(model, format!)).toEqual([]);
        return;
      }
      const show = (path?: string): Promise<Frame> => open(page, name, viewer, path);
      await check({ page, frame: await show(), model, viewer, show });
    });
