import {
  DurationMultipliers,
  DurationUnits,
  type IDuration,
  type TToggle,
} from '@venizia/ignis-helpers/common';

/** At most `limit` messages in each `window`; `{ use: false }` turns the limit off. */
export type TIPCRateLimit = TToggle<{ limit: number; window: IDuration }>;

/** The limit of a channel, an app and a remote entry that name none: 100 messages in each second. */
export const IPC_DEFAULT_RATE_LIMIT: TIPCRateLimit = {
  use: true,
  limit: 100,
  window: { value: 1, unit: DurationUnits.SECOND },
};

/** A fixed window: counts what arrives and says whether the next message is over the limit. */
export class IPCRateCounter {
  private count = 0;
  private windowStart = 0;
  private readonly windowMilliseconds: number;

  constructor(private readonly rateLimit: TIPCRateLimit) {
    this.windowMilliseconds = this.rateLimit.use
      ? (DurationMultipliers.toMilliseconds(this.rateLimit.window) ?? 0)
      : 0;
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
