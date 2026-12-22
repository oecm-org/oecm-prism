// Brings a published directory up to date with a new one, file by file. Viewers in other
// containers read these directories all the time, so files that did not change are left alone, and
// changed ones are replaced in one step.

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface Published {
  files: Array<{ path: string; size: number }>;
  /** A digest of all paths and contents. */
  revision: string;
}

/** The files in a directory and its subdirectories, sorted, with "/" between the names. */
export async function listFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { recursive: true, withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
    .map((path) => path.replaceAll('\\', '/'))
    .sort();
}

/**
 * Makes `target` hold the files of `source`. What a viewer wrote there itself, such as the layout
 * that Structurizr keeps next to the workspace, stays: only files that `record` names from the time
 * before are removed.
 */
export async function publish(source: string, target: string, record: string): Promise<Published> {
  const paths = await listFiles(source);
  const before = await readRecord(record);
  const digest = createHash('sha256');
  const files: Published['files'] = [];
  // Recorded first: files written before a crash are then still removed later.
  await mkdir(dirname(record), { recursive: true });
  await writeFile(record, JSON.stringify([...new Set([...before, ...paths])]));

  for (const path of paths) {
    const content = await readFile(join(source, path));
    digest.update(`${path}\0${content.length}\0`).update(content);
    files.push({ path, size: content.length });
    const file = join(target, path);
    if (content.equals(await readFile(file).catch(() => Buffer.alloc(0))) && content.length > 0)
      continue;
    await mkdir(dirname(file), { recursive: true });
    const temporary = join(dirname(file), `.prism-${process.pid}.tmp`);
    await writeFile(temporary, content);
    await rename(temporary, file);
  }
  const kept = new Set(paths);
  for (const path of before) {
    if (kept.has(path)) continue;
    await rm(join(target, path), { force: true });
    await removeEmptyParents(target, path);
  }
  await writeFile(record, JSON.stringify(paths));
  return { files, revision: digest.digest('hex').slice(0, 16) };
}

async function readRecord(record: string): Promise<string[]> {
  try {
    const paths = JSON.parse(await readFile(record, 'utf8')) as unknown;
    // The record is removed from by path, so it is only believed when its paths stay inside.
    if (!Array.isArray(paths)) return [];
    return paths.filter(
      (path): path is string =>
        typeof path === 'string' && !path.startsWith('/') && !path.split('/').includes('..'),
    );
  } catch {
    return [];
  }
}

async function removeEmptyParents(target: string, path: string): Promise<void> {
  for (let parent = dirname(path); parent !== '.'; parent = dirname(parent)) {
    try {
      await rmdir(join(target, parent));
    } catch {
      return; // not empty
    }
  }
}
