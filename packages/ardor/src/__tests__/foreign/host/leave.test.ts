import { DurationUnits, HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { BaseIPCController } from '../../../foreign/controller/index.ts';
import { checkLeave } from '../../../foreign/host/channel/leave.ts';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCCommand,
  type IIPCHandlerSource,
  IPCChannel,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignCommands, ForeignScopes } from '../../../foreign/wire/index.ts';
import { expectIPCError, rejectionOf } from '../ipc/ipc.helper.ts';

const opened: IIPCChannel[] = [];

/** The host end comes from a real `IPCServer` (no contract: results are not validated); the remote end serves `commands`. */
const open = (
  opts: { commands?: IIPCHandlerSource } = {},
): { host: IIPCChannel; remote: IIPCChannel } => {
  const { parent, child } = DirectIPCTransport.pair();
  const host = new IPCServer({}).connect({ remote: 'billing', transport: parent });
  const remote = new IPCChannel({
    remote: ForeignScopes.HOST,
    transport: child,
    commands: opts.commands,
  });

  opened.push(host, remote);

  return { host, remote };
};

describe('checkLeave with a bad timeout', () => {
  test('zero, negative, not a number and above the timer limit reject instead of letting the user leave', async () => {
    const { host: channel } = open();
    const bad: IDuration[] = [
      { value: 0, unit: DurationUnits.SECOND },
      { value: -1, unit: DurationUnits.SECOND },
      { value: Number.NaN, unit: DurationUnits.SECOND },
      { value: 30, unit: DurationUnits.DAY },
    ];

    for (const timeout of bad) {
      const failure = await rejectionOf({ task: checkLeave({ channel, timeout }) });

      expect(String(failure)).toContain('leave timeout');
    }
  });
});

const LeaveCommand = {
  command: ForeignCommands.CHECK_LEAVE,
  description: 'Asks whether the app may be left.',
  response: {
    schema: {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: (value: unknown) => {
          return { value };
        },
      },
    },
  },
} satisfies IIPCCommand;

class LeaveController extends BaseIPCController {
  isDirty = true;

  override bindRoutes(): void {
    this.bindRoute({ configs: LeaveCommand }).to({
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

describe('checkLeave', () => {
  test('an ARDOR remote whose controller answers isAllowed false blocks the leave', async () => {
    const controller = new LeaveController();

    controller.binding();

    const { host } = open({ commands: controller });

    const result = await checkLeave({ channel: host });
    expect(result).toEqual({ isAllowed: false });

    controller.isDirty = false;

    const result2 = await checkLeave({ channel: host });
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

    const result3 = await checkLeave({ channel: host });
    expect(result3).toEqual({ isAllowed: false });
  });

  test('asks with a 3 second timeout unless the caller gives one', async () => {
    const controller = new LeaveController();

    controller.binding();

    const { host } = open({ commands: controller });
    const invoke = spyOn(host, 'invoke');

    await checkLeave({ channel: host });

    expect(invoke.mock.calls[0]?.[0]).toMatchObject({
      timeout: { unit: DurationUnits.SECOND, value: 3 },
    });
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
    const answer = await checkLeave({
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

    const result4 = await checkLeave({ channel: host });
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

    const afterError = await checkLeave({ channel: throwing.host });

    expect(afterError).toEqual({ isAllowed: true });

    const malformed = open();

    malformed.remote.handle({
      command: ForeignCommands.CHECK_LEAVE,
      handler: () => {
        return 'not an answer';
      },
    });

    const afterNonsense = await checkLeave({ channel: malformed.host });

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

    const result5 = await checkLeave({ channel: host });
    expect(result5).toEqual({ isAllowed: true });
    const result6 = await checkLeave({ channel: undefined });
    expect(result6).toEqual({ isAllowed: true });
  });
});
