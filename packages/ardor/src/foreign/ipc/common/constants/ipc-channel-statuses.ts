import { ConstClass } from '@venizia/ignis-helpers/common';

/** Where a channel stands. */
export class IPCChannelStatuses extends ConstClass {
  static readonly CONNECTED = 'CONNECTED';
  /** Closed; `channel.reason` says why. */
  static readonly CLOSED = 'CLOSED';
}
