import type { TValueOrPromise } from '@venizia/ignis-inversion';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { Execution } from '@venizia/ignis-helpers/core';

/**
 * Runs the session hooks of `DefaultAuthProvider` one after the other, so a slow `onSessionStarted`
 * ends before a later `onSessionCleared`.
 */
export class SessionHookQueue {
  constructor(
    private readonly opts: {
      /** Read when a hook starts, so a subclass getter is asked each time. */
      timeoutMs: () => number;
      /** Gets a hook that threw or did not settle in time; the caller never sees it. */
      onFailure: (opts: { name: string; error: unknown }) => void;
    },
  ) {}

  private tail: Promise<void> = Promise.resolve();

  /** Settles once every hook queued so far has settled. */
  get idle(): Promise<void> {
    return this.tail;
  }

  /**
   * Calls a hook after the hooks called before it. Its failure, and a hook that has not settled after
   * `timeoutMs`, go to `onFailure` and never reach the caller. A hook that waits for a provider
   * method waits behind itself until that timeout.
   */
  run(opts: { name: string; run: () => TValueOrPromise<void> }): Promise<void> {
    const done = this.tail.then(async () => {
      try {
        const timeoutMs = this.opts.timeoutMs();
        await Execution.withTimeout({
          call: opts.run,
          timeout: { value: timeoutMs, unit: DurationUnits.MILLISECOND },
          message: `did not settle in ${timeoutMs} ms`,
        });
      } catch (error) {
        this.opts.onFailure({ name: opts.name, error });
      }
    });
    this.tail = done;

    return done;
  }
}
