import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignStylesheets } from '../../remote';
import { ForeignErrorCodes } from '../../wire';
import { registerDom, unregisterDom } from './dom.helper';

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
    expect(ForeignStylesheets.holders({ name: 'broken', expose: './app' })).toBe(0);
  });
});
