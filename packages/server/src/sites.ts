// The viewers that are a static site built from the model: DomainMap, the LikeC4 page that DomainMap
// builds, and the report of Archi.

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { drawable } from './archi.ts';
import type { Config } from './config.ts';

export interface SiteBuilder {
  /** The exported file that it is built from. */
  model: string;
  /** The program, with its arguments, that writes the site of that file to a directory. */
  command(config: Config, model: string, output: string): string[];
  /** The file without what the program cannot cope with, and what to say about that. */
  prepare?(content: string): { content: string; message: string } | undefined;
  /** What to open below the address of the site, when its first page says too little. */
  start?(output: string): Promise<string>;
}

const REPORT = resolve(import.meta.dirname, '../../archi/report.sh');

export const SITES: Readonly<Record<string, SiteBuilder>> = {
  'domain-map': {
    model: 'oecm/oecm.json',
    command: ({ domainMap }, model, output) => [
      process.execPath,
      join(domainMap, 'packages/cli/src/main.ts'),
      'site',
      model,
      '--output',
      output,
    ],
  },
  likec4: {
    model: 'oecm/oecm.json',
    command: ({ domainMap }, model, output) => [
      process.execPath,
      join(domainMap, 'tools/likec4/build.ts'),
      model,
      '--output',
      output,
      // The elements of the page link to DomainMap, which is served next to it.
      '--viewer-url',
      '../domain-map/',
    ],
  },
  archi: {
    model: 'archimate/model.xml',
    command: ({ archi }, model, output) => [REPORT, archi!, model, output],
    prepare(file) {
      const { content, left } = drawable(file);
      if (left.length === 0) return undefined;
      return { content, message: `Too large for Archi to draw, and left out: ${left.join(', ')}` };
    },
    // Its first page has only the description of the model, and the diagrams are three clicks away.
    async start(output) {
      const page = await readFile(join(output, 'index.html'), 'utf8');
      const view = /href="model\/views\/([^"]+)\.html"/.exec(page)?.[1];
      return view === undefined ? '' : `?${new URLSearchParams({ view })}`;
    },
  },
};

export class SiteError extends Error {}

/** Builds a site into an empty directory; gives what there is to say about it, if anything. */
export async function buildSite(
  builder: SiteBuilder,
  config: Config,
  output: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const exported = join(config.exports, builder.model);
  const reduced = `${output}.model`;
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  try {
    const prepared = builder.prepare?.(await readFile(exported, 'utf8'));
    if (prepared !== undefined) await writeFile(reduced, prepared.content);
    const model = prepared === undefined ? exported : reduced;
    await run(builder.command(config, model, output), signal);
    return prepared?.message;
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(reduced, { force: true });
  }
}

/** Runs a program; its output becomes the error when it fails. */
function run([program, ...args]: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    // A process group, because the builders start programs of their own, which have to stop too.
    const child = spawn(program!, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    const output: string[] = [];
    const collect = (chunk: string): void => {
      output.push(chunk);
      if (output.length > 200) output.shift();
    };
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);
    const abort = (): void => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // It ended by itself.
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    child.once('error', reject);
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(signal.reason as Error);
      else if (code === 0) resolve();
      else reject(new SiteError(lastLines(output.join('')) || `It ended with code ${code}`));
    });
  });
}

/** The end of a program's output, without colors. */
function lastLines(text: string): string {
  const plain = text.replaceAll(/\u001b\[[0-9;]*m/g, '').trim();
  return plain.split('\n').slice(-25).join('\n').slice(-3000);
}
