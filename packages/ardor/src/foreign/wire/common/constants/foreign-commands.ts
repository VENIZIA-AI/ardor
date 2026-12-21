import { ConstClass } from '@venizia/ignis-helpers/common';

/** The names of the commands ARDOR itself defines on a host to remote channel. */
export class ForeignCommands extends ConstClass {
  /** The host asks the remote whether the user may leave it; the remote answers `IForeignLeaveAnswer`. */
  static readonly CHECK_LEAVE = 'foreign.check_leave';
  /**
   * The host serves `IIPCServerDescription` (its contract and the remotes it holds) to every remote it connects, unless
   * its server turns that off. A remote states its own contract when it loads, not through this command.
   */
  static readonly DESCRIBE = 'foreign.describe';
}
