/**
 * Runs work one at a time. Requests that arrive meanwhile wait, and only the newest of them runs
 * next. Work that runs is not cut short by a new request: with a model that changes all the time,
 * slow work would then never finish.
 */
export class Latest<Request> {
  readonly #work: (request: Request, signal: AbortSignal) => Promise<void>;
  readonly #stop = new AbortController();
  #next: { request: Request } | undefined;
  #running = false;

  /** The signal of `work` is aborted when everything stops. */
  constructor(work: (request: Request, signal: AbortSignal) => Promise<void>) {
    this.#work = work;
  }

  request(request: Request): void {
    if (this.#stop.signal.aborted) return;
    this.#next = { request };
    if (!this.#running) void this.#run();
  }

  /** Whether a newer request waits for the work that runs. */
  get waiting(): boolean {
    return this.#next !== undefined;
  }

  stop(): void {
    this.#next = undefined;
    this.#stop.abort();
  }

  async #run(): Promise<void> {
    this.#running = true;
    while (this.#next !== undefined) {
      const { request } = this.#next;
      this.#next = undefined;
      try {
        await this.#work(request, this.#stop.signal);
      } catch (error) {
        if (!this.#stop.signal.aborted) console.error(error);
      }
    }
    this.#running = false;
  }
}
