import { ConstClass } from '@venizia/ignis-helpers/common';

/** The names of the commands ARDOR itself defines on a host to remote channel. */
export class ForeignCommands extends ConstClass {
  /** The host asks the remote whether the user may leave it; the remote answers `IForeignLeaveAnswer`. */
  static readonly CHECK_LEAVE = 'foreign.check_leave';
}

/** What a remote answers to `CHECK_LEAVE`. */
export interface IForeignLeaveAnswer {
  isAllowed: boolean;
}
