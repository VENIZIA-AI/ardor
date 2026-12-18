import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { HTTP } from '@venizia/ignis-helpers/common';
import { DirectIPCCarrier, type IIPCChannel, IPCChannel } from '../../../foreign/ipc/index.ts';
import {
  AbstractForeignApplication,
  ForeignApplication,
  ForeignStatuses,
  type IForeignDoMountOptions,
} from '../../../foreign/remote/index.ts';
import { ForeignAttributes, ForeignErrorCodes } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

const NAME = 'inventory';
const EXPOSE = './application';

class RecordingApplication extends AbstractForeignApplication {
  readonly calls: string[] = [];
  seen: IForeignDoMountOptions | undefined;
  seenIPC: IIPCChannel | undefined;
  failure: Error | undefined;
  gate: Promise<void> | undefined;

  protected async doMount(opts: IForeignDoMountOptions): Promise<void> {
    this.calls.push('doMount');
    this.seen = opts;
    this.seenIPC = this.ipc;

    if (this.gate) {
      await this.gate;
    }

    if (this.failure) {
      throw this.failure;
    }

    opts.mountElement.textContent = 'rendered';
  }

  protected doUnmount(): Promise<void> {
    this.calls.push('doUnmount');

    return Promise.resolve();
  }
}

const rejectionOf = (opts: { task: Promise<unknown> }): Promise<unknown> => {
  return opts.task.then(
    () => {
      return undefined;
    },
    (error: unknown) => {
      return error;
    },
  );
};

const newContainer = (): HTMLElement => {
  return document.body.appendChild(document.createElement('div'));
};

describe('AbstractForeignApplication', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  test('walks IDLE, MOUNTED, IDLE and hands the subclass the elements', async () => {
    const application = new RecordingApplication({ name: NAME, expose: EXPOSE });
    const container = newContainer();

    expect(application.status).toBe(ForeignStatuses.IDLE);

    await application.mount({ container, basePath: '/inventory' });

    expect(application.status).toBe(ForeignStatuses.MOUNTED);
    expect(application.seen?.basePath).toBe('/inventory');
    expect(application.seen?.mountElement.parentElement).toBe(container);
    expect(application.seen?.mountElement.getAttribute(ForeignAttributes.SCOPE)).toBe(NAME);
    expect(application.seen?.portalContainer.getAttribute(ForeignAttributes.SCOPE)).toBe(NAME);
    expect(container.textContent).toBe('rendered');

    await application.unmount();

    expect(application.status).toBe(ForeignStatuses.IDLE);
    expect(application.calls).toEqual(['doMount', 'doUnmount']);
    expect(container.children.length).toBe(0);
    expect(document.body.children.length).toBe(1);
  });

  test('refuses a second mount while MOUNTING and an unmount while IDLE', async () => {
    const application = new RecordingApplication({ name: NAME, expose: EXPOSE });
    const container = newContainer();

    let open: () => void = () => {
      return undefined;
    };

    application.gate = new Promise<void>((resolve) => {
      open = resolve;
    });

    const first = application.mount({ container, basePath: '/' });

    expect(application.status).toBe(ForeignStatuses.MOUNTING);

    const second = await rejectionOf({ task: application.mount({ container, basePath: '/' }) });

    expect(second).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_4.Conflict,
      normalized: { code: ForeignErrorCodes.APPLICATION_BUSY },
    });

    open();
    await first;
    await application.unmount();

    const idle = await rejectionOf({ task: application.unmount() });

    expect(idle).toMatchObject({ statusCode: HTTP.ResultCodes.RS_4.Conflict });
  });

  test('a failed doMount returns to IDLE, rethrows and removes the elements', async () => {
    const application = new RecordingApplication({ name: NAME, expose: EXPOSE });
    const container = newContainer();

    application.failure = new Error('boom');

    const error = await rejectionOf({ task: application.mount({ container, basePath: '/' }) });

    expect(error).toBe(application.failure);
    expect(application.status).toBe(ForeignStatuses.IDLE);
    expect(container.children.length).toBe(0);

    application.failure = undefined;
    await application.mount({ container, basePath: '/' });

    expect(application.status).toBe(ForeignStatuses.MOUNTED);

    await application.unmount();
  });

  test('attaches the stylesheets on mount and removes them on unmount', async () => {
    Reflect.set(window, `css__${NAME}__${EXPOSE}`, ['/inventory.css']);

    const application = new RecordingApplication({ name: NAME, expose: EXPOSE });
    const container = newContainer();

    await application.mount({ container, basePath: '/' });

    expect(document.head.querySelectorAll('link[href="/inventory.css"]').length).toBe(1);

    await application.unmount();

    expect(document.head.querySelectorAll('link[href="/inventory.css"]').length).toBe(0);

    Reflect.deleteProperty(window, `css__${NAME}__${EXPOSE}`);
  });

  test('the ipc channel of the host reaches the subclass', async () => {
    const { child } = DirectIPCCarrier.pair();
    const channel = new IPCChannel({ remote: NAME, carrier: child });
    const application = new RecordingApplication({ name: NAME, expose: EXPOSE });

    await application.mount({ container: newContainer(), basePath: '/', ipc: channel });

    expect(application.seenIPC).toBe(channel);
    expect(application.seen?.ipc).toBe(channel);

    await application.unmount();
  });
});

describe('ForeignApplication', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  test('from renders into a container and destroy unmounts it', async () => {
    const made: RecordingApplication[] = [];
    const provider = ForeignApplication.from({
      name: NAME,
      expose: EXPOSE,
      contractVersion: '2',
      create: (opts) => {
        const application = new RecordingApplication(opts);

        made.push(application);

        return application;
      },
    })();
    const dom = newContainer();

    expect(provider.contractVersion).toBe('2');

    await provider.render({ dom, basename: '/inventory' });

    expect(made.length).toBe(1);
    expect(made[0]?.status).toBe(ForeignStatuses.MOUNTED);
    expect(made[0]?.seen?.basePath).toBe('/inventory');

    await provider.destroy({ dom });

    expect(made[0]?.status).toBe(ForeignStatuses.IDLE);

    await provider.destroy({ dom });

    expect(made[0]?.calls).toEqual(['doMount', 'doUnmount']);
  });

  test('two containers are two applications; a second render into one container is refused', async () => {
    const made: RecordingApplication[] = [];
    const provider = ForeignApplication.from({
      name: NAME,
      expose: EXPOSE,
      create: (opts) => {
        const application = new RecordingApplication(opts);

        made.push(application);

        return application;
      },
    })();
    const first = newContainer();
    const second = newContainer();

    await provider.render({ dom: first });
    await provider.render({ dom: second });

    expect(made.length).toBe(2);
    expect(made[0]).not.toBe(made[1]);

    const error = await rejectionOf({ task: Promise.resolve(provider.render({ dom: first })) });

    expect(error).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_4.Conflict,
      normalized: { code: ForeignErrorCodes.CONTAINER_TAKEN },
    });

    await provider.destroy({ dom: first });

    expect(made[0]?.status).toBe(ForeignStatuses.IDLE);
    expect(made[1]?.status).toBe(ForeignStatuses.MOUNTED);

    await provider.destroy({ dom: second });
  });

  test('a failed mount forgets the container so it can be rendered again', async () => {
    let attempt = 0;
    const provider = ForeignApplication.from({
      name: NAME,
      expose: EXPOSE,
      create: (opts) => {
        const application = new RecordingApplication(opts);

        attempt += 1;

        if (attempt === 1) {
          application.failure = new Error('first try fails');
        }

        return application;
      },
    })();
    const dom = newContainer();

    const error = await rejectionOf({ task: Promise.resolve(provider.render({ dom })) });

    expect(error).toBeInstanceOf(Error);

    await provider.render({ dom });
    await provider.destroy({ dom });

    expect(attempt).toBe(2);
  });

  test('destroy during an in-flight render waits for it, then unmounts', async () => {
    const made: RecordingApplication[] = [];
    const gate = Promise.withResolvers<void>();
    const provider = ForeignApplication.from({
      name: NAME,
      expose: EXPOSE,
      create: (opts) => {
        const application = new RecordingApplication(opts);

        application.gate = gate.promise;
        made.push(application);

        return application;
      },
    })();
    const dom = newContainer();

    const rendering = Promise.resolve(provider.render({ dom }));
    const destroying = Promise.resolve(provider.destroy({ dom }));

    gate.resolve();
    await rendering;
    await destroying;

    expect(made[0]?.calls).toEqual(['doMount', 'doUnmount']);
    expect(made[0]?.status).toBe(ForeignStatuses.IDLE);
    expect(dom.children.length).toBe(0);
  });

  test('destroy during a render that fails leaves nothing to unmount', async () => {
    const gate = Promise.withResolvers<void>();
    const made: RecordingApplication[] = [];
    const provider = ForeignApplication.from({
      name: NAME,
      expose: EXPOSE,
      create: (opts) => {
        const application = new RecordingApplication(opts);

        application.gate = gate.promise;
        application.failure = new Error('late failure');
        made.push(application);

        return application;
      },
    })();
    const dom = newContainer();

    const rendering = rejectionOf({ task: Promise.resolve(provider.render({ dom })) });
    const destroying = Promise.resolve(provider.destroy({ dom }));

    gate.resolve();

    const result = await rendering;
    expect(result).toBeInstanceOf(Error);
    await destroying;

    expect(made[0]?.calls).toEqual(['doMount']);
  });

  test('fromArdor starts the application, renders, and on destroy runs the cleanup then stops it', async () => {
    const order: string[] = [];
    const application = {
      start: () => {
        order.push('start');

        return Promise.resolve();
      },
      stop: () => {
        order.push('stop');

        return Promise.resolve();
      },
    };
    const { child } = DirectIPCCarrier.pair();
    const channel = new IPCChannel({ remote: NAME, carrier: child });
    let seen: { basePath: string; ipc: IIPCChannel | undefined; inside: boolean } | undefined;
    const dom = newContainer();
    const provider = ForeignApplication.fromArdor({
      name: NAME,
      expose: EXPOSE,
      createApplication: () => {
        return application;
      },
      render: (opts) => {
        order.push('render');
        seen = {
          basePath: opts.basePath,
          ipc: opts.ipc,
          inside: dom.contains(opts.container) && opts.application === application,
        };

        return () => {
          order.push('cleanup');
        };
      },
    })();

    await provider.render({ dom, basename: '/inventory', ipc: channel });

    expect(order).toEqual(['start', 'render']);
    expect(seen).toEqual({ basePath: '/inventory', ipc: channel, inside: true });

    await provider.destroy({ dom });

    expect(order).toEqual(['start', 'render', 'cleanup', 'stop']);
  });

  test('fromArdor stops the application when render fails', async () => {
    const order: string[] = [];
    const provider = ForeignApplication.fromArdor({
      name: NAME,
      expose: EXPOSE,
      createApplication: () => {
        return {
          start: () => {
            order.push('start');

            return Promise.resolve();
          },
          stop: () => {
            order.push('stop');

            return Promise.resolve();
          },
        };
      },
      render: () => {
        throw new Error('render failed');
      },
    })();

    const error = await rejectionOf({
      task: Promise.resolve(provider.render({ dom: newContainer() })),
    });

    expect(error).toBeInstanceOf(Error);
    expect(order).toEqual(['start', 'stop']);
  });
});
