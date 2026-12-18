import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  type IDuration,
  type TToggle,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

/** At most `limit` messages in each `window`; `{ use: false }` turns the limit off. */
export type TIPCRateLimit = TToggle<{ limit: number; window: IDuration }>;

/** The limit of a channel, an app and a remote entry that name none: 100 messages in each second. */
export class IPCRateLimits {
  static readonly DEFAULT: TIPCRateLimit = {
    use: true,
    limit: 100,
    window: { value: 1, unit: DurationUnits.SECOND },
  };
}

/** A fixed window: counts what arrives and says whether the next message is over the limit. */
export class IPCRateCounter {
  private readonly rateLimit: TIPCRateLimit;
  private count = 0;
  private windowStart = 0;
  private readonly windowMilliseconds: number;

  constructor(opts: { rateLimit: TIPCRateLimit }) {
    this.rateLimit = opts.rateLimit;
    this.windowMilliseconds = IPCRateCounter.readWindow({ rateLimit: opts.rateLimit });
  }

  private static readWindow(opts: { rateLimit: TIPCRateLimit }): number {
    const { rateLimit } = opts;

    if (!rateLimit.use) {
      return 0;
    }

    const milliseconds = DurationMultipliers.toMilliseconds(rateLimit.window);

    if (
      milliseconds === null ||
      !Number.isFinite(milliseconds) ||
      milliseconds <= 0 ||
      !Number.isInteger(rateLimit.limit) ||
      rateLimit.limit <= 0
    ) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message:
          '[IPCRateCounter] a rate limit needs a positive whole limit and a window longer than zero | fix the rateLimit option',
      });
    }

    return milliseconds;
  }

  /** Counts one message; answers `false` when it is over the limit of the current window. */
  take(): boolean {
    if (!this.rateLimit.use) {
      return true;
    }

    const now = Date.now();

    if (now - this.windowStart >= this.windowMilliseconds) {
      this.windowStart = now;
      this.count = 0;
    }

    this.count += 1;

    return this.count <= this.rateLimit.limit;
  }
}
