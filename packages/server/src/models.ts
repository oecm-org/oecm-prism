// The models that can be shown: the one of the user, and the examples of oecm-examples.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from './config.ts';
import type { ModelChoice } from './state.ts';

export interface Source extends ModelChoice {
  directory: string;
  /** The root document, when it has a name of its own. */
  file: string | undefined;
}

/** The first one is shown at the start. */
export async function readSources(config: Config): Promise<Source[]> {
  const examples = await readExamples(join(config.examples, 'models'));
  // Without an example either, there is still the hint where a model is looked for.
  if (!config.hasModel && examples.length > 0) return examples;
  const own = {
    id: 'own',
    name: 'Your model',
    example: false,
    directory: config.model,
    file: config.modelFile,
  };
  return [own, ...examples];
}

async function readExamples(directory: string): Promise<Source[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const examples = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async ({ name: id }): Promise<Source> => {
        const text = await readFile(join(directory, id, 'oecm.yaml'), 'utf8').catch(() => '');
        // The server reads no YAML by itself, and the examples have their name on one line.
        const name = /^name: *(.+)$/m.exec(text)?.[1]?.replace(/ \(demo\)$/, '') ?? id;
        return {
          id: `example-${id}`,
          name,
          example: true,
          directory: join(directory, id),
          file: undefined,
        };
      }),
  );
  return examples.sort((a, b) => a.name.localeCompare(b.name));
}
