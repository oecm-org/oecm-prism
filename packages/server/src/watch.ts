// Notices changes of the model directory by polling. Bind mounts of Docker Desktop do not pass on
// every file event of the host, so that fs.watch would miss changes there.

import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

/** Directories that hold no part of a model, but may hold many files. */
const SKIPPED = new Set(['node_modules', '.git', '.oecm']);

/** The files of a directory with their time and size, as one text that changes when they do. */
export async function snapshot(directory: string): Promise<string> {
  const lines: string[] = [];
  const walk = async (relative: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(join(directory, relative), { withFileTypes: true });
    } catch {
      return; // gone or unreadable, which the export reports
    }
    await Promise.all(
      entries.map(async (entry) => {
        const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
        if (entry.isDirectory()) {
          if (!SKIPPED.has(entry.name)) await walk(path);
          return;
        }
        try {
          const { mtimeMs, size } = await stat(join(directory, path));
          lines.push(`${path}\0${mtimeMs}\0${size}`);
        } catch {
          // Removed since the directory was read, or a dangling link.
        }
      }),
    );
  };
  await walk('');
  return lines.sort().join('\n');
}

export interface Watcher {
  stop(): void;
}

/**
 * Calls `changed` once at the start and after every change, when the files have been the same for
 * one interval, so that an editor or a checkout that writes many files causes one export.
 */
export function watch(directory: string, interval: number, changed: () => void): Watcher {
  let reported: string | undefined;
  let seen: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const check = async (): Promise<void> => {
    const started = performance.now();
    const current = await snapshot(directory);
    if (stopped) return;
    if (current !== reported && (current === seen || reported === undefined)) {
      reported = current;
      changed();
    }
    seen = current;
    // A directory that takes long to read is read less often.
    timer = setTimeout(check, Math.max(interval, (performance.now() - started) * 5));
  };
  void check();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
