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

/** The entry a remote's `BaseIPCController` binds to answer `CHECK_LEAVE` (`bindRoute({ configs: ForeignLeaveCommand })`). */
export const ForeignLeaveCommand: IForeignLeaveCommand = {
  command: ForeignCommands.CHECK_LEAVE,
  response: {
    schema: {
      '~standard': {
        version: 1,
        vendor: 'ardor',
        validate: (value: unknown) => {
          const isAllowed: unknown =
            typeof value === 'object' && value !== null
              ? Reflect.get(value, 'isAllowed')
              : undefined;

          if (typeof isAllowed === 'boolean') {
            return { value: { isAllowed } };
          }

          return { issues: [{ message: 'isAllowed must be a boolean', path: ['isAllowed'] }] };
        },
      },
    },
  },
};
