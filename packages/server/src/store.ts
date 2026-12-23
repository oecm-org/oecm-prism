// Holds the state that the portal shows, and tells listeners when it changes.

import type { PrismState } from './state.ts';

export type Listener = (state: PrismState) => void;

export class Store {
  #state: PrismState;
  readonly #listeners = new Set<Listener>();
  #scheduled = false;

  constructor(state: PrismState) {
    this.#state = state;
  }

  get state(): PrismState {
    return this.#state;
  }

  /** Replaces members of the state; changes made in one go are told once. */
  update(change: Partial<PrismState>): void {
    this.#state = { ...this.#state, ...change };
    if (this.#scheduled) return;
    this.#scheduled = true;
    setImmediate(() => {
      this.#scheduled = false;
      for (const listener of this.#listeners) listener(this.#state);
    });
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
