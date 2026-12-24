// The demo is the portal without a server: a directory of files that a web server only hands out, with
// the state and the exports of each example in it (tools/demo). `vite build --mode demo` builds it.

import type { ModelChoice, PrismState } from '@oecm-prism/server/state';
import { changeModel, shownModel, watchAddress } from './router.tsx';

/** Shows the model that the address names, or else the first one. */
export async function connectDemo(show: (state: PrismState) => void): Promise<void> {
  const models = await read<ModelChoice[]>('models/index.json');
  let shown: string | undefined;
  const follow = async (): Promise<void> => {
    const id = shownModel();
    if (!models.some((model) => model.id === id)) return changeModel(models[0]!.id, true);
    if (id === shown) return;
    shown = id;
    const state = await read<PrismState>(`models/${id}/state.json`);
    // Another one may have been chosen meanwhile.
    if (id === shown) show({ ...state, models });
  };
  watchAddress(() => void follow());
  await follow();
}

async function read<Content>(path: string): Promise<Content> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as Content;
}
