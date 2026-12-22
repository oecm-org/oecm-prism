import { cp, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readConfig } from '../src/config.ts';
import { runExport } from '../src/export-worker.ts';
import { VIEWERS } from '../src/registry.ts';
import { temporary, write } from './helpers.ts';

const { tools } = readConfig();
const example = join(tools, 'packages/specification/examples/platform');

async function run(directory: string, modelFile?: string) {
  const model = join(directory, 'model');
  const staging = join(directory, 'staging');
  return runExport({ model, modelFile, tools, staging, cache: join(directory, 'cache') });
}

describe.skipIf(!existsSync(example))('runExport with oecm-tools', () => {
  it('exports a model to every format that a viewer reads', async () => {
    const directory = await temporary();
    await cp(example, join(directory, 'model'), { recursive: true });
    const { model, formats } = await run(directory);
    expect(model).toMatchObject({ status: 'valid', file: 'oecm.yaml', name: 'Example platform' });
    const ids = formats!.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(VIEWERS.flatMap((viewer) => viewer.formats)));
    expect(formats!.filter(({ failed }) => failed)).toEqual([]);
    const text = await readFile(join(directory, 'staging/oecm/oecm.json'), 'utf8');
    expect(JSON.parse(text)).toMatchObject({ name: 'Example platform' });
  });

  it('tells where the errors of a model are', async () => {
    const directory = await temporary();
    await write(directory, {
      'model/oecm.yaml':
        "oecm: '1.0'\nname: Broken\nsystems:\n  shop: { name: Shop, owner: nobody }\n",
    });
    const { model, formats } = await run(directory);
    expect(formats).toBeUndefined();
    expect(model).toMatchObject({ status: 'invalid', name: 'Broken' });
    expect(model.problems[0]).toMatchObject({
      severity: 'error',
      location: expect.stringMatching(/^oecm\.yaml:4:\d+$/) as string,
    });
  });

  it('reads no file outside of the model directory', async () => {
    const directory = await temporary();
    await write(directory, {
      'secret.yaml': 'name: Secret',
      'model/oecm.yaml': "oecm: '1.0'\nname: { $include: ../secret.yaml#/name }\n",
    });
    const { model } = await run(directory);
    expect(model.status).toBe('invalid');
    expect(model.name).toBeUndefined();
    expect((await run(directory, '../secret.yaml')).model.status).toBe('missing');
  });
});
