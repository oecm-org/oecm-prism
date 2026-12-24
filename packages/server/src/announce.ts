// Says in the log where to open Prism, for whoever started it: at once, and again as the last thing
// when the viewers are there, so that nobody has to look for it.

import type { PrismState } from './state.ts';
import type { Store } from './store.ts';

/** How long to wait for services that do not answer, in milliseconds. They may be left out. */
const PATIENCE = 180_000;

export function announce(
  store: Store,
  address: string,
  { log = console.log, patience = PATIENCE } = {},
): void {
  log(`OECM Prism is at ${address} and starts its viewers.`);
  let patient = true;
  const look = (): void => {
    if (!isSettled(store.state, patient)) return;
    unsubscribe();
    clearTimeout(timer);
    log(summary(store.state, address));
  };
  const unsubscribe = store.subscribe(look);
  const timer = setTimeout(() => {
    patient = false;
    look();
  }, patience);
  timer.unref();
}

/** Whether nothing more is about to change without a change of the model. */
function isSettled({ busy, model, formats, viewers }: PrismState, patient: boolean): boolean {
  if (busy || model.status === 'waiting') return false;
  // Without a valid model, there is nothing that the viewers could show.
  if (formats.length === 0) return true;
  const ahead = ['waiting', 'updating', ...(patient ? ['offline'] : [])];
  return !viewers.some(({ status }) => ahead.includes(status));
}

function summary({ formats, viewers }: PrismState, address: string): string {
  const silent = viewers.filter(({ status }) => status === 'offline').map(({ title }) => title);
  const lines = [
    `OECM Prism is ${formats.length === 0 ? 'running, but has no valid model yet' : 'ready'}`,
    '',
    `    ${address}`,
    ...(silent.length === 0
      ? []
      : [
          '',
          `No answer from ${silent.join(', ')}.`,
          'Unless that is on purpose, "docker compose logs" says why.',
        ]),
  ];
  const rule = '='.repeat(Math.max(...lines.map((line) => line.length)) + 4);
  return ['', rule, '', ...lines.map((line) => `  ${line}`.trimEnd()), '', rule, ''].join('\n');
}
