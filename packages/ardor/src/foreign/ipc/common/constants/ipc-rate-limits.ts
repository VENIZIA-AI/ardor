import type { TIPCRateLimit } from '../types.ts';
import { DurationUnits } from '@venizia/ignis-helpers/common';

/** The limit of a channel, an app and a remote entry that name none: 100 messages in each second. */
export class IPCRateLimits {
  static readonly DEFAULT: TIPCRateLimit = {
    use: true,
    limit: 100,
    window: { value: 1, unit: DurationUnits.SECOND },
  };
}
