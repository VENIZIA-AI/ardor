import type { IIPCCommand, IIPCSchema } from '../ipc/index.ts';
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

/** The contract entry of `CHECK_LEAVE`: no args, answers `IForeignLeaveAnswer`. */
export interface IForeignLeaveCommand extends IIPCCommand {
  readonly command: typeof ForeignCommands.CHECK_LEAVE;
  readonly response: { readonly schema: IIPCSchema<IForeignLeaveAnswer> };
}

/**
 * The entry a remote's `BaseIPCController` binds to answer `CHECK_LEAVE` (`bindRoute({ configs: ForeignLeaveCommand })`).
 * It types the handler's answer; no side validates a result, so its schema never runs on the wire.
 */
export const ForeignLeaveCommand: IForeignLeaveCommand = {
  command: ForeignCommands.CHECK_LEAVE,
  response: {
    schema: {
      '~standard': {
        version: 1,
        vendor: 'ardor',
        validate: (value: unknown) => {
          return { value: { isAllowed: Reflect.get(Object(value), 'isAllowed') !== false } };
        },
      },
    },
  },
};
