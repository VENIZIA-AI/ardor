import { DurationUnits } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
  DirectIPCTransport,
  type IIPCCommand,
  type IIPCEvent,
  IPCChannel,
  type TIPCRateLimit,
} from '../../../foreign/ipc/index.ts';
import { flush, rejectionOf } from './ipc.helper.ts';

const PING: IIPCCommand = {
  command: 'ping',
  description: 'Answers the same value.',
  response: {
    schema: {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: (value) => {
          return { value };
        },
      },
    },
  },
};

const TICK: IIPCEvent = {
  event: 'tick',
  description: 'A tick.',
  schema: PING.response.schema,
};

const limit = (opts: { count: number; milliseconds?: number }): TIPCRateLimit => {
  return {
    use: true,
    limit: opts.count,
    window: { value: opts.milliseconds ?? 1000, unit: DurationUnits.MILLISECOND },
  };
};

const open = (opts: { rateLimit?: TIPCRateLimit; commandLimit?: TIPCRateLimit }) => {
  const { parent, child } = DirectIPCTransport.pair();
  const received: unknown[] = [];
  const serving = new IPCChannel({
    remote: 'frame',
    transport: parent,
    rateLimit: opts.rateLimit,
    contract: {
      version: '1',
      description: 'A contract with one rate limited command.',
      commands: { PING: { ...PING, rateLimit: opts.commandLimit } },
      events: {},
    },
  });
  const calling = new IPCChannel({ remote: 'host', transport: child });

  serving.handle({
    command: 'ping',
    handler: () => {
      return 'pong';
    },
  });
  serving.listen({
    configs: TICK,
    handler: ({ req }) => {
      const data = req.valid('data');
      received.push(data);
    },
  });

  return { serving, calling, received };
};

const callMany = async (opts: {
  calling: IPCChannel;
  count: number;
}): Promise<{ ok: number; limited: number }> => {
  const outcomes = await Promise.all(
    Array.from({ length: opts.count }, () => {
      return opts.calling.invoke({ command: 'ping' }).then(
        () => {
          return 'ok';
        },
        (error: unknown) => {
          return Reflect.get(Object(error), 'statusCode') === 429 ? 'limited' : 'other';
        },
      );
    }),
  );

  return {
    ok: outcomes.filter((outcome) => {
      return outcome === 'ok';
    }).length,
    limited: outcomes.filter((outcome) => {
      return outcome === 'limited';
    }).length,
  };
};

afterEach(() => {
  spyOn(Date, 'now').mockRestore();
});

describe('the rate limit of a channel', () => {
  test('100 calls in one window all pass, the 101st gets 429, the next window passes again', async () => {
    let now = 1_000_000;

    spyOn(Date, 'now').mockImplementation(() => {
      return now;
    });

    const { calling } = open({});
    const first = await callMany({ calling, count: 100 });
    const over = await rejectionOf({ task: calling.invoke({ command: 'ping' }) });

    expect(first).toEqual({ ok: 100, limited: 0 });
    expect(over).toMatchObject({ statusCode: 429, normalized: { code: 'ipc.rate_limited' } });

    now += 1000;

    const next = await calling.invoke({ command: 'ping' });

    expect(next).toBe('pong');
  });

  test('a custom limit is respected', async () => {
    const { calling } = open({ rateLimit: limit({ count: 3 }) });

    const result = await callMany({ calling, count: 5 });
    expect(result).toEqual({ ok: 3, limited: 2 });
  });

  test('a limit of { use: false } never answers 429', async () => {
    const { calling } = open({ rateLimit: { use: false } });

    const result2 = await callMany({ calling, count: 250 });
    expect(result2).toEqual({ ok: 250, limited: 0 });
  });

  test('a command limit replaces the channel limit for that command', async () => {
    const { calling } = open({
      rateLimit: limit({ count: 2 }),
      commandLimit: limit({ count: 5 }),
    });

    const result3 = await callMany({ calling, count: 7 });
    expect(result3).toEqual({ ok: 5, limited: 2 });
  });

  test('an event over the limit is dropped without an answer', async () => {
    const { calling, received } = open({ rateLimit: limit({ count: 2 }) });

    for (let index = 0; index < 5; index += 1) {
      calling.emit({
        configs: TICK,
        data: index,
      });
    }

    await flush();
    await Bun.sleep(10);

    expect(received).toEqual([0, 1]);
  });

  test('calls to unknown commands count against the limit too', async () => {
    const { calling } = open({ rateLimit: limit({ count: 2 }) });
    const outcomes = await Promise.all(
      Array.from({ length: 4 }, () => {
        return rejectionOf({ task: calling.invoke({ command: 'nope' }) });
      }),
    );
    const statuses = outcomes.map((error) => {
      return Reflect.get(Object(error), 'statusCode');
    });

    expect(statuses).toEqual([501, 501, 429, 429]);
  });

  test('a limit that cannot work is refused when the channel is made', () => {
    const { parent } = DirectIPCTransport.pair();

    expect(() => {
      return new IPCChannel({
        remote: 'frame',
        transport: parent,
        rateLimit: limit({ count: 0 }),
      });
    }).toThrow();
    expect(() => {
      return new IPCChannel({
        remote: 'frame',
        transport: parent,
        rateLimit: limit({ count: 5, milliseconds: 0 }),
      });
    }).toThrow();
  });

  test('the limit is per channel: a second channel is not affected', async () => {
    const one = open({ rateLimit: limit({ count: 2 }) });
    const two = open({ rateLimit: limit({ count: 2 }) });

    const result4 = await callMany({ calling: one.calling, count: 4 });
    expect(result4).toEqual({ ok: 2, limited: 2 });
    const result5 = await callMany({ calling: two.calling, count: 2 });
    expect(result5).toEqual({ ok: 2, limited: 0 });
  });
});
