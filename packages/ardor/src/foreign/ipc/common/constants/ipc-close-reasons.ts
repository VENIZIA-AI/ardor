import { ConstClass } from '@venizia/ignis-helpers/common';

/** Why a channel was closed. */
export class IPCCloseReasons extends ConstClass {
  /** This side closed the channel itself. */
  static readonly HOST_CLOSED = 'HOST_CLOSED';
  /** The other end, or its transport, closed. */
  static readonly TARGET_CLOSED = 'TARGET_CLOSED';
}
