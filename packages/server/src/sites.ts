// The viewers that are a static site built from the model: DomainMap and the LikeC4 page that
// DomainMap builds.

import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

export interface SiteBuilder {
  /** The arguments of Node.js that write the site of a normalized model to a directory. */
  command(domainMap: string, model: string, output: string): string[];
}

export const SITES: Readonly<Record<string, SiteBuilder>> = {
  'domain-map': {
    command: (domainMap, model, output) => [
      join(domainMap, 'packages/cli/src/main.ts'),
      'site',
      model,
      '--output',
      output,
    ],
  },
  likec4: {
    command: (domainMap, model, output) => [
      join(domainMap, 'tools/likec4/build.ts'),
      model,
      '--output',
      output,
      // The elements of the page link to DomainMap, which is served next to it.
      '--viewer-url',
      '../domain-map/',
    ],
  },
};

export class SiteError extends Error {}

/** Builds a site into an empty directory. */
export async function buildSite(
  builder: SiteBuilder,
  domainMap: string,
  model: string,
  output: string,
  signal: AbortSignal,
): Promise<void> {
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  try {
    await runNode(builder.command(domainMap, model, output), signal);
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  }
}

/** Runs a Node.js program; its output becomes the error when it fails. */
function runNode(args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    // A process group, because the builders start programs of their own, which have to stop too.
    const child = spawn(process.execPath, args, {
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
