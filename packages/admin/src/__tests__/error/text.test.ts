import React from 'react';

import { ErrorText } from '#src/error/text';
import { useNotifyError } from '#src/error/use-notify-error';
import { englishMessages } from '#src/i18n/locales/index';
import { DefaultI18nProvider } from '#src/i18n/provider';
import { act, renderHook } from '@testing-library/react';
import { Container, getError } from '@venizia/ignis-inversion';
import { describe, expect, test } from 'bun:test';
import { I18nContextProvider, NotificationContextProvider, useNotificationContext } from 'ra-core';

type TNotifyError = Parameters<ReturnType<typeof useNotifyError>>[0];

type TNotifyOptions = Parameters<ReturnType<typeof useNotifyError>>[1];

const GENERIC = 'ra.notification.http_error';

const i18nProvider = new DefaultI18nProvider({
  languages: [{ locale: 'en', name: 'English' }],
  i18nSources: {
    en: {
      ...englishMessages,
      server: {
        closed: 'The service is closed for maintenance',
        wait: 'Back in %{minutes} minutes',
        jobs: '%{smart_count} job |||| %{smart_count} jobs',
      },
    },
  },
  locale: { persist: { use: false } },
}).value(new Container());

const failure = (opts: { statusCode: number; code: string; args?: Record<string, unknown> }) => {
  return getError({
    statusCode: opts.statusCode,
    message: { code: opts.code, text: 'The server text', args: opts.args },
  });
};

/** What the hook shows for one error: nothing, or the key and the arguments react-admin gets. */
const shownByHook = (opts: { error: TNotifyError; options?: TNotifyOptions }) => {
  const { result, unmount } = renderHook(
    () => {
      return { notifyError: useNotifyError(), notification: useNotificationContext() };
    },
    {
      wrapper: ({ children }: { children?: React.ReactNode }) => {
        return React.createElement(I18nContextProvider, {
          value: i18nProvider,
          children: React.createElement(NotificationContextProvider, null, children),
        });
      },
    },
  );

  act(() => {
    result.current.notifyError(opts.error, opts.options);
  });

  const [notification] = result.current.notification.notifications;
  unmount();

  return notification
    ? { message: notification.message, args: notification.notificationOptions?.messageArgs }
    : undefined;
};

const resolved = (opts: { error: TNotifyError; messageArgs?: Record<string, unknown> }) => {
  const { error, messageArgs } = opts;

  const translate = (key: string, options?: Record<string, unknown>) => {
    return i18nProvider.translate(key, options);
  };

  return Object.hasOwn(opts, 'messageArgs')
    ? ErrorText.resolve({ error, translate, messageArgs })
    : ErrorText.resolve({ error, translate });
};

describe('ErrorText.resolve', () => {
  test('a 4xx keeps its code and arguments, with no check of the catalogue', () => {
    const error = failure({ statusCode: 400, code: 'server.unknown', args: { a: 1 } });

    expect(resolved({ error })).toEqual({ type: 'text', key: 'server.unknown', args: { a: 1 } });
  });

  test('a 5xx whose sentence is complete is the code with its arguments', () => {
    const error = failure({ statusCode: 503, code: 'server.wait', args: { minutes: 2 } });

    expect(resolved({ error })).toEqual({ type: 'text', key: 'server.wait', args: { minutes: 2 } });
  });

  test('a 5xx with no sentence, or an unfilled one, is the generic text', () => {
    expect(resolved({ error: failure({ statusCode: 500, code: 'server.unknown' }) })).toEqual({
      type: 'generic',
      key: GENERIC,
    });
    expect(resolved({ error: failure({ statusCode: 500, code: 'server.wait' }) })).toEqual({
      type: 'generic',
      key: GENERIC,
    });
  });

  test('the generic answer cannot be changed by a caller', () => {
    const first = resolved({ error: failure({ statusCode: 500, code: 'server.unknown' }) });

    expect(() => {
      return Reflect.set(first, 'key', 'x');
    }).not.toThrow();
    expect(Reflect.set(first, 'key', 'x')).toBe(false);
    expect(resolved({ error: failure({ statusCode: 500, code: 'server.unknown' }) })).toEqual({
      type: 'generic',
      key: GENERIC,
    });
  });

  test('the response schema mismatch keeps its code on a 5xx', () => {
    const error = failure({ statusCode: 502, code: 'core.fetch.schema_mismatch' });

    expect(resolved({ error })).toEqual({
      type: 'text',
      key: 'core.fetch.schema_mismatch',
      args: {},
    });
  });

  test('messageArgs replace the arguments of the error, an empty object too', () => {
    const error = failure({ statusCode: 503, code: 'server.wait', args: { minutes: 2 } });

    expect(resolved({ error, messageArgs: { minutes: 9 } })).toEqual({
      type: 'text',
      key: 'server.wait',
      args: { minutes: 9 },
    });
    expect(resolved({ error, messageArgs: {} })).toEqual({ type: 'generic', key: GENERIC });
    expect(resolved({ error, messageArgs: undefined })).toEqual({ type: 'generic', key: GENERIC });
  });

  test('no code: a 5xx and an Error are generic, an AbortError below 500 is none', () => {
    const noCode = (thrown: unknown) => {
      return resolved({ error: Reflect.apply(Object, undefined, [thrown]) });
    };

    expect(noCode({ statusCode: 500 })).toEqual({ type: 'generic', key: GENERIC });
    expect(noCode(new Error('boom'))).toEqual({ type: 'generic', key: GENERIC });
    expect(noCode(new DOMException('aborted', 'AbortError'))).toEqual({ type: 'none' });
    expect(noCode({ statusCode: 400, normalized: { code: 5 } })).toEqual({ type: 'none' });
  });
});

describe('ErrorText.resolve gives the answer useNotifyError shows', () => {
  const cases: Array<[string, TNotifyError, TNotifyOptions]> = [
    ['a 400', failure({ statusCode: 400, code: 'server.wait', args: { minutes: 3 } }), undefined],
    ['a 400 with no sentence', failure({ statusCode: 400, code: 'server.unknown' }), undefined],
    ['a complete 503', failure({ statusCode: 503, code: 'server.closed' }), undefined],
    [
      'a 503 filled',
      failure({ statusCode: 503, code: 'server.wait', args: { minutes: 2 } }),
      undefined,
    ],
    ['a 503 unfilled', failure({ statusCode: 503, code: 'server.wait' }), undefined],
    ['a 500 with no sentence', failure({ statusCode: 500, code: 'server.unknown' }), undefined],
    [
      'a 5xx with a null argument',
      failure({ statusCode: 503, code: 'server.wait', args: { minutes: null } }),
      undefined,
    ],
    [
      'a 5xx with an object argument',
      failure({ statusCode: 503, code: 'server.wait', args: { minutes: { v: 1 } } }),
      undefined,
    ],
    [
      'a 5xx with an _ of the server',
      failure({ statusCode: 503, code: 'server.closed', args: { ['_']: 'x' } }),
      undefined,
    ],
    [
      'a plural with a count',
      failure({ statusCode: 503, code: 'server.jobs', args: { ['smart_count']: 2 } }),
      undefined,
    ],
    ['a plural with no count', failure({ statusCode: 503, code: 'server.jobs' }), undefined],
    [
      'a schema mismatch',
      failure({ statusCode: 502, code: 'core.fetch.schema_mismatch' }),
      undefined,
    ],
    [
      'options completing a 503',
      failure({ statusCode: 503, code: 'server.wait' }),
      { messageArgs: { minutes: 2 } },
    ],
    [
      'options emptying a 503',
      failure({ statusCode: 503, code: 'server.wait', args: { minutes: 2 } }),
      { messageArgs: {} },
    ],
    [
      'options on a generic 5xx',
      failure({ statusCode: 500, code: 'server.unknown' }),
      { messageArgs: { name: 'o' } },
    ],
    [
      'options with an _ of the app',
      failure({ statusCode: 503, code: 'server.closed' }),
      { messageArgs: { ['_']: 'app' } },
    ],
    [
      'a status of 500 and no code',
      Reflect.apply(Object, undefined, [{ statusCode: 500 }]),
      undefined,
    ],
    ['an Error', Reflect.apply(Object, undefined, [new Error('boom')]), undefined],
    [
      'an AbortError',
      Reflect.apply(Object, undefined, [new DOMException('a', 'AbortError')]),
      undefined,
    ],
    [
      'a 400 whose code is a number',
      Reflect.apply(Object, undefined, [{ statusCode: 400, normalized: { code: 5 } }]),
      undefined,
    ],
  ];

  test.each(cases)('%s', (_name, error, options) => {
    const hasOverride = options !== undefined && Object.hasOwn(options, 'messageArgs');
    const answer = hasOverride
      ? resolved({ error, messageArgs: options.messageArgs })
      : resolved({ error });
    const shown = shownByHook({ error, options });

    if (answer.type === 'none') {
      expect(shown).toBeUndefined();

      return;
    }

    expect(shown?.message).toBe(answer.key);
    expect(shown?.args).toEqual(answer.type === 'text' ? answer.args : options?.messageArgs);
  });
});
