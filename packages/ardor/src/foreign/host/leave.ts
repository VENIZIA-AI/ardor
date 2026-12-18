import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { IIPCTypedChannel, ILooseIPCContract } from '../ipc/index.ts';
import { ForeignCommands, ForeignScopes, type IForeignLeaveAnswer } from '../wire/index.ts';

/** Options of `ForeignLeave.check`. */
export interface IForeignLeaveCheckOptions {
  /** The host's end of the remote's channel; without one the user may leave. */
  channel: IIPCTypedChannel<ILooseIPCContract> | undefined;
  /** How long the remote has to answer; `ForeignLeave.TIMEOUT` (3 s) when absent. */
  timeout?: IDuration;
  /** Aborting stops the wait; the user may then leave. */
  signal?: AbortSignal;
}

/** Asks a mounted remote, before the host leaves it, whether the user may go. */
export class ForeignLeave {
  /** How long a remote has to answer `CHECK_LEAVE` when the caller gives no timeout. */
  static readonly TIMEOUT: IDuration = { unit: DurationUnits.SECOND, value: 3 };

  /**
   * Invokes `CHECK_LEAVE` on the remote. Only an answer of `{ isAllowed: false }` blocks; no channel, a
   * timeout (504), an unserved command (501), a closed channel (503) or any other failure lets the user
   * leave, so a broken remote never traps the user. The answer is read, not validated.
   */
  static async check(opts: IForeignLeaveCheckOptions): Promise<IForeignLeaveAnswer> {
    const { channel, timeout, signal } = opts;

    if (!channel) {
      return { isAllowed: true };
    }

    try {
      const answer: unknown = await channel.invoke({
        command: ForeignCommands.CHECK_LEAVE,
        timeout: timeout ?? ForeignLeave.TIMEOUT,
        signal,
      });
      const isBlocked =
        typeof answer === 'object' && answer !== null && Reflect.get(answer, 'isAllowed') === false;

      return { isAllowed: !isBlocked };
    } catch (error) {
      LoggerFactory.getLogger([ForeignScopes.LEAVE]).debug(
        'Leave check got no answer, the user may leave | Remote: %s | Error: %o',
        channel.remote,
        error,
      );

      return { isAllowed: true };
    }
  }
}
