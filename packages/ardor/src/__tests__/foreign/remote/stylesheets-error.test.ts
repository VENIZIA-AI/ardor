import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignStylesheets } from '../../../foreign/remote/stylesheet/stylesheet.ts';
import { ForeignErrorCodes } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

describe('ForeignStylesheets with an unreadable stylesheet', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: false });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  test('rejects with the stylesheet error code and leaves no link', async () => {
    Reflect.set(window, 'css__broken__./app', ['/broken.css']);
    const stylesheets = new ForeignStylesheets({ name: 'broken', expose: './app' });

    let failure: unknown;

    try {
      await stylesheets.attach({
        container: document.body.appendChild(document.createElement('div')),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Error);
    expect(Reflect.get(Object(failure), 'statusCode')).toBe(502);
    expect(failure).toMatchObject({
      normalized: { code: ForeignErrorCodes.STYLESHEET_UNREADABLE },
    });
    expect(document.head.querySelectorAll('link').length).toBe(0);
  });
});

describe('ForeignStylesheets with a stylesheet that never settles', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: 'never' });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  test('rejects with 409 as soon as detach runs and leaves no element and no link', async () => {
    Reflect.set(window, 'css__silent__./app', ['/silent.css']);
    const container = document.body.appendChild(document.createElement('div'));
    const bodyChildren = document.body.children.length;
    const stylesheets = new ForeignStylesheets({ name: 'silent', expose: './app' });

    const attaching = stylesheets.attach({ container }).then(
      () => {
        return undefined;
      },
      (error: unknown) => {
        return error;
      },
    );

    expect(document.head.querySelectorAll('link').length).toBe(1);

    stylesheets.detach();
    const failure = await attaching;

    expect(failure).toBeInstanceOf(Error);
    expect(Reflect.get(Object(failure), 'statusCode')).toBe(409);
    expect(String(Reflect.get(Object(failure), 'message'))).toContain('detached while attaching');
    expect(container.children.length).toBe(0);
    expect(document.body.children.length).toBe(bodyChildren);
    expect(document.head.querySelectorAll('link').length).toBe(0);
  });
});
