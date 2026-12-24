// Which versions this server runs with, so that the overview can say how new they are.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Config } from './config.ts';
import type { Part } from './state.ts';

const PRISM = resolve(import.meta.dirname, '../../..');

export async function readParts({ tools, domainMap, examples }: Config): Promise<Part[]> {
  const part = async (name: string, directory: string): Promise<Part> => ({
    name,
    homepage: `https://github.com/oecm-org/${name}`,
    version: await versionOf(directory),
    revision: await commitOf(join(directory, '.git')),
  });
  return Promise.all([
    part('oecm-prism', PRISM),
    part('oecm-tools', tools),
    part('domain-map', domainMap),
    part('oecm-examples', examples),
  ]);
}

// Both are undefined when the directory does not say: they are only for information.

async function versionOf(directory: string): Promise<string | undefined> {
  try {
    const { version } = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    return typeof version === 'string' ? version : undefined;
  } catch {
    return undefined;
  }
}

/** Read from the files of git, since the image has no git and only these of its files. */
async function commitOf(git: string): Promise<string | undefined> {
  const read = (path: string): Promise<string> => readFile(join(git, path), 'utf8').catch(() => '');
  const head = (await read('HEAD')).trim();
  const branch = /^ref: (refs\/.+)$/.exec(head)?.[1];
  const commit =
    branch === undefined
      ? head
      : (await read(branch)).trim() ||
        (await read('packed-refs'))
          .split('\n')
          .find((line) => line.endsWith(` ${branch}`))
          ?.split(' ')[0];
  return commit !== undefined && /^[0-9a-f]{40,}$/.test(commit) ? commit : undefined;
}
