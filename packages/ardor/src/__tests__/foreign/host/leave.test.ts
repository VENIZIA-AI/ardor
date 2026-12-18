import { afterEach, describe, expect, test } from 'bun:test';

import { DurationUnits, HTTP } from '@venizia/ignis-helpers/common';

import { BaseIPCController } from '../../../foreign/controller/index.ts';
import { ForeignLeave } from '../../../foreign/host/leave.ts';
import {
  DirectIPCCarrier,
  type IIPCChannel,
  type IIPCHandlerSource,
  IPCChannel,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { expectIPCError } from '../ipc/ipc.helper.ts';
import {
  ForeignCommands,
  ForeignLeaveCommand,
  ForeignScopes,
} from '../../../foreign/wire/index.ts';

const opened: IIPCChannel[] = [];

/** The host end comes from a real `IPCServer` (no contract: results are not validated); the remote end serves `commands`. */
const open = (
  opts: { commands?: IIPCHandlerSource } = {},
): { host: IIPCChannel; remote: IIPCChannel } => {
  const { parent, child } = DirectIPCCarrier.pair();
  const host = new IPCServer({}).connect({ remote: 'billing', carrier: parent });
  const remote = new IPCChannel({
    remote: ForeignScopes.HOST,
    carrier: child,
    commands: opts.commands,
  });

  opened.push(host, remote);

  return { host, remote };
};

class LeaveController extends BaseIPCController {
  isDirty = true;

  override bindRoutes(): void {
    this.bindRoute({ configs: ForeignLeaveCommand }).to({
      handler: () => {
        return { isAllowed: !this.isDirty };
      },
    });
  }

  override bindEvents(): void {}
}

afterEach(() => {
  const channels = opened.splice(0);

  for (const channel of channels) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }
});

describe('ForeignLeave.check', () => {
  test('an ARDOR remote whose controller answers isAllowed false blocks the leave', async () => {
    const controller = new LeaveController();

    controller.binding();

    const { host } = open({ commands: controller });

    const result = await ForeignLeave.check({ channel: host });
    expect(result).toEqual({ isAllowed: false });

    controller.isDirty = false;

    const result2 = await ForeignLeave.check({ channel: host });
    expect(result2).toEqual({ isAllowed: true });
  });

  test('a non-ARDOR remote serving with ipc.handle blocks the leave the same way', async () => {
    const { host, remote } = open();

    remote.handle({
      command: ForeignCommands.CHECK_LEAVE,
      handler: () => {
        return { isAllowed: false };
      },
    });

    const result3 = await ForeignLeave.check({ channel: host });
    expect(result3).toEqual({ isAllowed: false });
  });

  test('a remote that never answers lets the leave go ahead once the timeout passes', async () => {
    const { host, remote } = open();

    remote.handle({
      command: ForeignCommands.CHECK_LEAVE,
      handler: () => {
        return new Promise<never>(() => {});
      },
    });

    const startedAt = Date.now();
    const answer = await ForeignLeave.check({
      channel: host,
      timeout: { unit: DurationUnits.MILLISECOND, value: 30 },
    });

    expect(answer).toEqual({ isAllowed: true });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(29);
  });

  test('a remote that does not serve CHECK_LEAVE (501) lets the leave go ahead', async () => {
    const { host } = open();

    await expectIPCError({
      task: host.invoke({ command: ForeignCommands.CHECK_LEAVE }),
      statusCode: HTTP.ResultCodes.RS_5.NotImplemented,
      code: IPCErrorCodes.COMMAND_UNKNOWN,
    });

    const result4 = await ForeignLeave.check({ channel: host });
    expect(result4).toEqual({ isAllowed: true });
  });

  test('a handler that throws (500) or an answer that is not isAllowed lets the leave go ahead', async () => {
    const throwing = open();

    throwing.remote.handle({
      command: ForeignCommands.CHECK_LEAVE,
      handler: () => {
        throw new Error('form crashed');
      },
    });

    const afterError = await ForeignLeave.check({ channel: throwing.host });

    expect(afterError).toEqual({ isAllowed: true });

    const malformed = open();

    malformed.remote.handle({
      command: ForeignCommands.CHECK_LEAVE,
      handler: () => {
        return 'not an answer';
      },
    });

    const afterNonsense = await ForeignLeave.check({ channel: malformed.host });

    expect(afterNonsense).toEqual({ isAllowed: true });
  });

  test('a closed channel (503) or no channel at all lets the leave go ahead', async () => {
    const { host } = open();

    host.close({ reason: IPCCloseReasons.HOST_CLOSED });

    await expectIPCError({
      task: host.invoke({ command: ForeignCommands.CHECK_LEAVE }),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });

    const result5 = await ForeignLeave.check({ channel: host });
    expect(result5).toEqual({ isAllowed: true });
    const result6 = await ForeignLeave.check({ channel: undefined });
    expect(result6).toEqual({ isAllowed: true });
  });

  test('the remote gets 3 s by default', () => {
    expect(ForeignLeave.TIMEOUT).toEqual({ unit: DurationUnits.SECOND, value: 3 });
  });
});

describe('ForeignLeaveCommand', () => {
  test('names CHECK_LEAVE, takes no args and its schema accepts only a boolean isAllowed', async () => {
    const { validate } = ForeignLeaveCommand.response.schema['~standard'];

    expect(ForeignLeaveCommand.command).toBe(ForeignCommands.CHECK_LEAVE);
    expect(ForeignLeaveCommand.request).toBeUndefined();
    const result = await validate({ isAllowed: false });
    expect(result).toEqual({ value: { isAllowed: false } });
    const result2 = await validate({ isAllowed: 'no' });
    expect(result2).toMatchObject({ issues: [{ path: ['isAllowed'] }] });
    const result3 = await validate(null);
    expect(result3).toMatchObject({ issues: [{ path: ['isAllowed'] }] });
  });
});
