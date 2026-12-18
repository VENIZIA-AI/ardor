import { spyOn } from 'bun:test';

import { LoggerFactory } from '@venizia/ignis-helpers/core';

/** Silences one logger method for the running test, so the test asserts the calls instead. */
export class LogWatch {
  private static readonly restores: Array<() => void> = [];

  static on(opts: { scope: string; method: 'error' | 'warn' | 'debug' }) {
    const spy = spyOn(LoggerFactory.getLogger([opts.scope]), opts.method).mockImplementation(() => {
      return undefined;
    });
    LogWatch.restores.push(() => {
      return spy.mockRestore();
    });

    return spy;
  }

  static restore(): void {
    const restores = LogWatch.restores.splice(0);

    for (const restore of restores) {
      restore();
    }
  }
}
