import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignWire, type IForeignApplication, type IForeignMountOptions } from '../../wire';
import { registerDom, unregisterDom } from './dom.helper';

describe('ForeignWire', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  test('names the container dom and the base path basename, and spreads the props', () => {
    const container = document.createElement('div');
    const render = ForeignWire.toRender({
      container,
      basePath: '/inventory',
      moduleName: 'inventory',
      props: { tenant: 'a' },
    });

    expect(render.dom).toBe(container);
    expect(render.basename).toBe('/inventory');
    expect(render.moduleName).toBe('inventory');
    expect(render.tenant).toBe('a');
  });

  test('reads a render back to the mount names, with / as the base path when none is given', () => {
    const dom = document.createElement('div');
    const mount = ForeignWire.toMount({ dom, tenant: 'a' });

    expect(mount.container).toBe(dom);
    expect(mount.basePath).toBe('/');
    expect(mount.props).toEqual({ tenant: 'a' });
  });

  test('keeps the memory route among the props of a mount', () => {
    const dom = document.createElement('div');
    const memoryRoute = { entryPath: '/orders' };
    const mount = ForeignWire.toMount({ dom, basename: '/x', memoryRoute });

    expect(mount.basePath).toBe('/x');
    expect(mount.props).toEqual({ memoryRoute });
  });

  test('wraps an application into the provider shape the host calls', async () => {
    const calls: string[] = [];
    const received: IForeignMountOptions[] = [];
    const application: IForeignApplication = {
      mount: (opts) => {
        received.push(opts);
        calls.push('mount');

        return Promise.resolve();
      },
      unmount: () => {
        calls.push('unmount');

        return Promise.resolve();
      },
    };
    const provider = ForeignWire.provider({
      create: () => {
        return application;
      },
    })();
    const dom = document.createElement('div');

    await provider.render({ dom, basename: '/inventory' });
    await provider.destroy({ dom });

    expect(calls).toEqual(['mount', 'unmount']);
    expect(received[0]?.container).toBe(dom);
    expect(received[0]?.basePath).toBe('/inventory');
  });
});
