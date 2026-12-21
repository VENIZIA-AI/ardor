import { ConstClass } from '@venizia/ignis-helpers/common';

/** The names of the commands ARDOR itself defines on a host to remote channel. */
export class ForeignCommands extends ConstClass {
  /** The host asks the remote whether the user may leave it; the remote answers `IForeignLeaveAnswer`. */
  static readonly CHECK_LEAVE = 'foreign.check_leave';
  /**
   * Answers a contract description as `IPCContract.describe` writes it. A remote that states its contract serves it to
   * the host; the host serves `IIPCServerDescription` to every remote it connects, unless its server turns that off.
   */
  static readonly DESCRIBE = 'foreign.describe';
}
