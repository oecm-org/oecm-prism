import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { watch } from '../src/watch.ts';
import { temporary, until, write } from './helpers.ts';

const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

describe('watch', () => {
  it('tells once at the start and once after changes', async () => {
    const directory = await temporary();
    await write(directory, { 'oecm.yaml': 'a' });
    let changes = 0;
    const watcher = watch(directory, 50, () => (changes += 1));
    onTestFinished(() => watcher.stop());
    await until(
      () => changes,
      (count) => count === 1,
    );
    await pause(200);
    expect(changes).toBe(1);

    await write(directory, { 'oecm.yaml': 'ab', 'orders/oecm.yaml': 'c' });
    await until(
      () => changes,
      (count) => count === 2,
    );
    await rm(join(directory, 'orders/oecm.yaml'));
    await until(
      () => changes,
      (count) => count === 3,
    );
    await write(directory, { 'node_modules/a/index.js': 'x', '.git/index': 'y' });
    await pause(200);
    expect(changes).toBe(3);
  });

  it('waits until the files stay the same', async () => {
    const directory = await temporary();
    let changes = 0;
    const watcher = watch(directory, 100, () => (changes += 1));
    onTestFinished(() => watcher.stop());
    await until(
      () => changes,
      (count) => count === 1,
    );
    for (let index = 0; index < 12; index++) {
      await write(directory, { [`${index}.yaml`]: 'x' });
      await pause(30);
    }
    await until(
      () => changes,
      (count) => count > 1,
    );
    await pause(300);
    expect(changes).toBe(2);
  });

  it('starts with a directory that does not exist yet', async () => {
    const directory = join(await temporary(), 'model');
    let changes = 0;
    const watcher = watch(directory, 50, () => (changes += 1));
    onTestFinished(() => watcher.stop());
    await until(
      () => changes,
      (count) => count === 1,
    );
    await write(directory, { 'oecm.yaml': 'a' });
    await until(
      () => changes,
      (count) => count === 2,
    );
  });
});
