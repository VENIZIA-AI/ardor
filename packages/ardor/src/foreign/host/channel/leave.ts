import { DurationUnits } from '@venizia/ignis-helpers/common';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { IIPCChannel } from '../../ipc/common/types.ts';
import { ForeignCommands, ForeignScopes } from '../../wire/common/constants/index.ts';
import type { IForeignLeaveAnswer } from '../../wire/common/types.ts';
import { ForeignDurations } from '../../wire/durations.ts';

const LEAVE_TIMEOUT: IDuration = { unit: DurationUnits.SECOND, value: 3 };

/**
 * Asks the remote whether the user may leave. Only an answer of `{ isAllowed: false }` blocks; no channel, a
 * timeout, an unserved command or any other failure lets the user leave, so a broken remote never traps them.
 */
export const checkLeave = async (opts: {
  channel: Pick<IIPCChannel, 'invoke' | 'remote'> | undefined;
  timeout?: IDuration;
  signal?: AbortSignal;
}): Promise<IForeignLeaveAnswer> => {
  const { channel, timeout, signal } = opts;
  const wait = timeout ?? LEAVE_TIMEOUT;

  ForeignDurations.check({
    name: channel?.remote ?? 'the remote',
    option: 'the leave timeout',
    value: wait,
  });

  if (!channel) {
    return { isAllowed: true };
  }

  try {
    const answer: unknown = await channel.invoke({
      command: ForeignCommands.CHECK_LEAVE,
      timeout: wait,
      signal,
    });
    const isBlocked =
      typeof answer === 'object' && answer !== null && Reflect.get(answer, 'isAllowed') === false;

    return { isAllowed: !isBlocked };
  } catch (error) {
    LoggerFactory.getLogger([ForeignScopes.OUTLET]).debug(
      'Leave check got no answer, the user may leave | Remote: %s | Error: %o',
      channel.remote,
      error,
    );

    return { isAllowed: true };
  }
};
