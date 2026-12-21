import { act, createElement, type ReactElement, useEffect } from 'react';

import { getError } from '@venizia/ignis-inversion';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { DirectIPCTransport, IPCChannel, IPCErrorCodes } from '../../../foreign/ipc/index.ts';
import { ForeignApplication } from '../../../foreign/remote/index.ts';
import { ForeignReact, IPCChannelHook } from '../../../foreign/remote/react/index.ts';
import { ForeignTunnel } from '../../../foreign/remote/tunnel/index.ts';
import { IPCTunnelNames } from '../../../foreign/tunnel/index.ts';
import { TestCommands, TestContract } from '../ipc/ipc.fixture.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

const useShellChannel = IPCChannelHook.create<{
  source: typeof TestContract;
  target: typeof TestContract;
}>();

const application = {
  start: () => {
    return Promise.resolve();
  },
};

const elements = () => {
  return {
    container: document.body.appendChild(document.createElement('div')),
    portalContainer: document.body.appendChild(document.createElement('div')),
  };
};

describe('ForeignReact.render', () => {
  test('renders the component with what the host gave and answers the cleanup that unmounts it', async () => {
    const seen: string[] = [];
    const render = ForeignReact.render<typeof application>({
      component: (props) => {
        useEffect(() => {
          seen.push('mounted');

          return () => {
            seen.push('unmounted');
          };
        }, []);

        return createElement(
          'p',
          null,
          `${props.basePath}|${props.portalContainer.tagName}|${props.props?.x}`,
        );
      },
    });
    const { container, portalContainer } = elements();
    let cleanup: (() => unknown) | undefined;

    await act(async () => {
      const result = await render({
        application,
        container,
        portalContainer,
        basePath: '/shop',
        props: { x: 1 },
      });
      cleanup = result;
    });
    expect(container.textContent).toBe('/shop|DIV|1');
    expect(seen).toEqual(['mounted']);

    await act(async () => {
      await cleanup?.();
    });
    expect(seen).toEqual(['mounted', 'unmounted']);
    expect(container.childNodes.length).toBe(0);
  });

  test('gives the component the channel to the host through the hook', async () => {
    const transports = DirectIPCTransport.pair();
    const host = new IPCChannel({ remote: 'inventory', transport: transports.parent });
    const remote = new IPCChannel({ remote: 'shell', transport: transports.child });
    const heard: string[] = [];

    host.handle({
      command: TestCommands.PING,
      handler: () => {
        heard.push('pinged');

        return true;
      },
    });

    const render = ForeignReact.render<typeof application>({
      component: (): ReactElement => {
        const channel = useShellChannel();

        useEffect(() => {
          channel.invoke({ command: TestCommands.PING }).then(
            () => {
              heard.push('answered');
            },
            (error) => {
              heard.push(String(error));
            },
          );
        }, [channel]);

        return createElement('span', null, 'ok');
      },
    });
    const { container, portalContainer } = elements();

    await act(async () => {
      await render({ application, container, portalContainer, basePath: '/', ipc: remote });
    });
    await Bun.sleep(20);
    expect(heard).toEqual(['pinged', 'answered']);
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('gives the component the raw channel, so it can ask the shell for a tunnel', async () => {
    const transports = DirectIPCTransport.pair();
    const host = new IPCChannel({ remote: 'shop', transport: transports.parent });
    const remote = new IPCChannel({ remote: 'host', transport: transports.child });
    const asked: unknown[] = [];
    const outcome: string[] = [];

    host.handle({
      command: IPCTunnelNames.TUNNEL,
      handler: (context) => {
        asked.push(context.req.valid('args'));

        throw getError({
          statusCode: 403,
          messageCode: IPCErrorCodes.COMMAND_FORBIDDEN,
          message: 'no grant',
        });
      },
    });

    const render = ForeignReact.render<typeof application>({
      component: (props): ReactElement => {
        useEffect(() => {
          if (!props.ipc) {
            return;
          }

          ForeignTunnel.open({ channel: props.ipc, to: 'inventory', contract: TestContract }).then(
            () => {
              outcome.push('opened');
            },
            (error) => {
              outcome.push(String(Object(error).statusCode));
            },
          );
        }, [props.ipc]);

        return createElement('span', null, 'ok');
      },
    });
    const { container, portalContainer } = elements();

    await act(async () => {
      await render({ application, container, portalContainer, basePath: '/', ipc: remote });
    });
    await Bun.sleep(20);
    expect(asked).toEqual([{ to: 'inventory' }]);
    expect(outcome).toEqual(['403']);
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('is the render of fromArdor as it stands: the user returns nothing and destroy leaves nothing', async () => {
    const { container } = elements();
    const provider = ForeignApplication.fromArdor({
      name: 'shop',
      expose: './application',
      createApplication: () => {
        return application;
      },
      render: ForeignReact.render({
        component: () => {
          return createElement('p', null, 'hello');
        },
      }),
    })();

    await act(async () => {
      await provider.render({ dom: container, basename: '/' });
    });
    expect(container.textContent).toContain('hello');

    await act(async () => {
      await provider.destroy({ dom: container });
    });
    expect(container.textContent).toBe('');
  });
});
