import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignWire } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

describe('ForeignWire', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
  });

  afterAll(async () => {
    await unregisterDom();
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
});
