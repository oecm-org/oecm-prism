import { readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listFiles, publish } from '../src/publish.ts';
import { temporary, write } from './helpers.ts';

describe('publish', () => {
  it('leaves files that did not change alone, and replaces and removes the others', async () => {
    const directory = await temporary();
    const [source, target, record] = ['new', 'target', 'record.json'].map((name) =>
      join(directory, name),
    ) as [string, string, string];
    await write(source, { 'same.txt': 'same', 'a/changed.txt': 'one', 'b/c/gone.txt': 'gone' });
    const first = await publish(source, target, record);
    expect(first.files.map(({ path }) => path)).toEqual([
      'a/changed.txt',
      'b/c/gone.txt',
      'same.txt',
    ]);
    await utimes(join(target, 'same.txt'), 1, 1);

    const next = join(directory, 'next');
    await write(next, { 'same.txt': 'same', 'a/changed.txt': 'two', 'empty.txt': '' });
    const second = await publish(next, target, record);
    expect(second.revision).not.toBe(first.revision);
    expect(await listFiles(target)).toEqual(['a/changed.txt', 'empty.txt', 'same.txt']);
    expect(await readdir(target)).not.toContain('b');
    expect(await readFile(join(target, 'a/changed.txt'), 'utf8')).toBe('two');
    expect((await stat(join(target, 'same.txt'))).mtimeMs).toBe(1000);
    expect((await publish(next, target, record)).revision).toBe(second.revision);
  });

  it('keeps what a viewer wrote next to its export', async () => {
    const directory = await temporary();
    const target = join(directory, 'target');
    const record = join(directory, 'record.json');
    await write(directory, { 'new/workspace.dsl': 'workspace {}', 'target/workspace.json': '{}' });
    await publish(join(directory, 'new'), target, record);
    await publish(join(directory, 'nothing'), target, record);
    expect(await listFiles(target)).toEqual(['workspace.json']);
  });

  it('never removes files outside of the target', async () => {
    const directory = await temporary();
    await write(directory, { 'keep.txt': 'keep', 'target/a.txt': 'a' });
    const record = join(directory, 'record.json');
    await writeFile(record, JSON.stringify(['../keep.txt', join(directory, 'keep.txt'), 'a.txt']));
    await publish(join(directory, 'nothing'), join(directory, 'target'), record);
    expect(await listFiles(directory)).toEqual(['keep.txt', 'record.json']);
  });
});
