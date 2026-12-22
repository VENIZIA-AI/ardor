import { HTTP } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCErrorContext,
  IPCChannel,
  IPCChannelHandle,
  IPCContract,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { LooseThemeChanged, TestContract } from './ipc.fixture.ts';
import { flush, schemaOf } from './ipc.helper.ts';

const { THEME_CHANGED } = TestContract.events;

const isLoud = (value: unknown): value is { mode: string; volume: number } => {
  return typeof Reflect.get(Object(value), 'volume') === 'number';
};

/** The event of `THEME_CHANGED` with another schema, as a newer contract of the same remote states it. */
const LoudContract = IPCContract.define({
  contract: {
    version: '2',
    description: 'The same event with a stricter schema.',
    commands: {},
    events: {
      THEME_CHANGED: {
        event: THEME_CHANGED.event,
        description: 'The theme changed, with a volume.',
        schema: schemaOf({ check: isLoud, path: ['volume'] }),
      },
    },
  },
});

const opened: IIPCChannel[] = [];

afterEach(() => {
  const channels = opened.splice(0);

  for (const channel of channels) {
    channel.close({ reason: 'HOST_CLOSED' });
  }
});

/** The two ends as the outlet makes them: the host's through a server that knows no contract of the remote. */
const open = () => {
  const errors: IIPCErrorContext[] = [];
  const { parent, child } = DirectIPCTransport.pair();
  const server = new IPCServer({
    onError: (context) => {
      errors.push(context);
    },
  });
  const host = server.connect({ remote: 'billing', transport: parent });
  const remote = new IPCChannel({ remote: 'host', name: 'billing', transport: child });

  opened.push(host, remote);

  return {
    host,
    remote,
    errors,
    shell: new IPCChannelHandle<typeof TestContract, typeof TestContract>({ channel: host }),
    loudShell: new IPCChannelHandle<typeof TestContract, typeof LoudContract>({ channel: host }),
    app: new IPCChannelHandle<typeof TestContract, typeof TestContract>({ channel: remote }),
  };
};

describe('IPCChannelHandle.listen', () => {
  test('on the host, data that breaks the schema does not reach the handler and onError names the event', async () => {
    const { shell, remote, errors } = open();
    const heard: string[] = [];

    shell.listen({
      configs: THEME_CHANGED,
      handler: ({ req }) => {
        heard.push(req.valid('data').mode);
      },
    });

    remote.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(heard).toEqual(['dark']);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      remote: 'billing',
      event: THEME_CHANGED.event,
      error: {
        statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
        normalized: { code: 'ipc.invalid' },
      },
    });
  });

  test('two listeners of one event are each checked by their own entry', async () => {
    const { shell, loudShell, remote, errors } = open();
    const heard: string[] = [];

    shell.listen({
      configs: THEME_CHANGED,
      handler: ({ req }) => {
        heard.push(`plain ${req.valid('data').mode}`);
      },
    });
    loudShell.listen({
      configs: LoudContract.events.THEME_CHANGED,
      handler: ({ req }) => {
        heard.push(`loud ${req.valid('data').volume}`);
      },
    });

    remote.emit({ configs: LooseThemeChanged, data: { mode: 'dark' } });
    remote.emit({ configs: LooseThemeChanged, data: { mode: 1, volume: 3 } });
    remote.emit({ configs: LooseThemeChanged, data: { mode: 'light', volume: 4 } });
    await flush();

    expect(heard).toEqual(['plain dark', 'loud 3', 'plain light', 'loud 4']);
    expect(errors).toHaveLength(2);
  });

  test('two listeners with the same entry report wrong data once', async () => {
    const { shell, remote, errors } = open();
    const heard: string[] = [];

    const handler = ({ req }: { req: { valid(target: 'data'): { mode: string } } }): void => {
      heard.push(req.valid('data').mode);
    };

    shell.listen({ configs: THEME_CHANGED, handler });
    shell.listen({
      configs: THEME_CHANGED,
      handler: (context) => {
        handler(context);
      },
    });

    remote.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    await flush();

    expect(heard).toEqual([]);
    expect(errors).toHaveLength(1);
  });

  test('stopping one listener leaves the other, and its schema', async () => {
    const { shell, remote, errors } = open();
    const heard: string[] = [];

    const stop = shell.listen({
      configs: THEME_CHANGED,
      handler: () => {
        heard.push('stopped');
      },
    });

    shell.listen({
      configs: THEME_CHANGED,
      handler: ({ req }) => {
        heard.push(req.valid('data').mode);
      },
    });
    stop();
    stop();

    remote.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(heard).toEqual(['dark']);
    expect(errors).toHaveLength(1);
  });

  test('a handler given to two listeners stays until both are stopped', async () => {
    const { shell, remote } = open();
    const heard: string[] = [];

    const handler = ({ req }: { req: { valid(target: 'data'): { mode: string } } }): void => {
      heard.push(req.valid('data').mode);
    };

    const stop = shell.listen({ configs: THEME_CHANGED, handler });

    shell.listen({ configs: THEME_CHANGED, handler });
    stop();

    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(heard).toEqual(['dark']);
  });

  test.each([{ end: 'the listener stops' }, { end: 'the channel closes' }])(
    'the handler does not run when $end while the data is checked',
    async ({ end }) => {
      const { shell, host, remote } = open();
      const gate = Promise.withResolvers<{ value: { mode: string } }>();
      const validate = mock(() => {
        return gate.promise;
      });
      const heard: string[] = [];

      const stop = shell.listen({
        configs: {
          ...THEME_CHANGED,
          schema: { '~standard': { version: 1, vendor: 'ardor-test', validate } },
        },
        handler: ({ req }) => {
          heard.push(req.valid('data').mode);
        },
      });

      remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
      await flush();
      expect(validate).toHaveBeenCalledTimes(1);

      if (end === 'the listener stops') {
        stop();
      } else {
        host.close({ reason: 'HOST_CLOSED' });
      }

      gate.resolve({ value: { mode: 'dark' } });
      await flush();

      expect(heard).toEqual([]);
    },
  );

  test('a remote does not check what the shell sends', async () => {
    const { app, host, errors } = open();
    const heard: unknown[] = [];

    app.listen({
      configs: THEME_CHANGED,
      handler: ({ req }) => {
        heard.push(req.valid('data'));
      },
    });

    host.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    await flush();

    expect(heard).toEqual([{ mode: 1 }]);
    expect(errors).toEqual([]);
  });
});
