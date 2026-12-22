// Which versions this server runs with, so that the overview can say how new they are.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Config } from './config.ts';
import type { Part } from './state.ts';

const PRISM = resolve(import.meta.dirname, '../../..');

export async function readParts({ tools, domainMap, revisions }: Config): Promise<Part[]> {
  const part = async (
    name: string,
    directory: string,
    revision: string | undefined,
  ): Promise<Part> => ({
    name,
    homepage: `https://github.com/apostx/${name}`,
    version: await versionOf(directory),
    revision,
  });
  return Promise.all([
    part('oecm-prism', PRISM, revisions.prism),
    part('oecm-tools', tools, revisions.tools),
    part('domain-map', domainMap, revisions.domainMap),
  ]);
}

/** Undefined when the package does not say: the versions are only for information. */
async function versionOf(directory: string): Promise<string | undefined> {
  try {
    const { version } = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    return typeof version === 'string' ? version : undefined;
  } catch {
    return undefined;
  }
}
