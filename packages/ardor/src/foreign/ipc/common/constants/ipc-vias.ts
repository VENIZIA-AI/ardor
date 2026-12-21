import { ConstClass } from '@venizia/ignis-helpers/common';

/** The road a call or an event came by. */
export class IPCVias extends ConstClass {
  /** The channel between a remote and the shell. */
  static readonly HOST = 'host';
  /** A tunnel between two remotes. */
  static readonly TUNNEL = 'tunnel';
}
