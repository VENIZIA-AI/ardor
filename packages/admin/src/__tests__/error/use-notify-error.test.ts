import React from 'react';

import { useNotifyError } from '#src/error/use-notify-error';
import { englishMessages, vietnameseMessages } from '#src/i18n/locales/index';
import { DefaultI18nProvider } from '#src/i18n/provider';
import { act, renderHook } from '@testing-library/react';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { Container, getError } from '@venizia/ignis-inversion';
import { describe, expect, spyOn, test } from 'bun:test';
import {
  I18nContextProvider,
  type I18nProvider,
  NotificationContextProvider,
  useNotificationContext,
} from 'ra-core';

type TNotifyError = Parameters<ReturnType<typeof useNotifyError>>[0];

interface IWrapperProps {
  readonly children?: React.ReactNode;
}

const Wrapper = ({ children }: IWrapperProps) => {
  return React.createElement(NotificationContextProvider, null, children);
};

const buildError = () => {
  return getError({
    message: { code: 'app.failed', text: 'Something failed', args: { name: 'x' } },
  });
};

const buildStatusError = (opts: { statusCode: number }) => {
  return getError({
    statusCode: opts.statusCode,
    message: { code: 'app.failed', text: 'Something failed', args: { name: 'x' } },
  });
};

const setupTest = () => {
  return renderHook(
    () => {
      return {
        notifyError: useNotifyError(),
        notificationContext: useNotificationContext(),
      };
    },
    { wrapper: Wrapper },
  );
};

describe('useNotifyError', () => {
  test('calls notify with normalized code, error type, and message arguments', () => {
    const { result } = setupTest();
    const error: TNotifyError = buildError();

    act(() => {
      result.current.notifyError(error);
    });

    expect(result.current.notificationContext.notifications).toHaveLength(1);
    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.message).toBe('app.failed');
    expect(notification?.type).toBe('error');
    expect(notification?.notificationOptions).toEqual({
      messageArgs: { name: 'x' },
    });
  });

  test('allows extra options to override notification type', () => {
    const { result } = setupTest();
    const error: TNotifyError = buildError();

    act(() => {
      result.current.notifyError(error, { type: 'warning' });
    });

    expect(result.current.notificationContext.notifications).toHaveLength(1);
    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.message).toBe('app.failed');
    expect(notification?.type).toBe('warning');
    expect(notification?.notificationOptions).toEqual({
      messageArgs: { name: 'x' },
    });
  });

  test('allows extra options to override message arguments and add custom notification options', () => {
    const { result } = setupTest();
    const error: TNotifyError = buildError();

    act(() => {
      result.current.notifyError(error, {
        messageArgs: { name: 'override' },
        autoHideDuration: 5000,
      });
    });

    expect(result.current.notificationContext.notifications).toHaveLength(1);
    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.message).toBe('app.failed');
    expect(notification?.type).toBe('error');
    expect(notification?.notificationOptions).toEqual({
      messageArgs: { name: 'override' },
      autoHideDuration: 5000,
    });
  });

  test.each([500, 503, 504, 599])(
    'a %i shows the generic server message, without arguments',
    (statusCode) => {
      const { result } = setupTest();

      act(() => {
        result.current.notifyError(buildStatusError({ statusCode }));
      });

      const [notification] = result.current.notificationContext.notifications;
      expect(notification?.message).toBe('ra.notification.http_error');
      expect(notification?.type).toBe('error');
      expect(notification?.notificationOptions).toEqual({});
    },
  );

  test.each([400, 422, 499])('a %i keeps its code and arguments', (statusCode) => {
    const { result } = setupTest();

    act(() => {
      result.current.notifyError(buildStatusError({ statusCode }));
    });

    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.message).toBe('app.failed');
    expect(notification?.notificationOptions).toEqual({ messageArgs: { name: 'x' } });
  });

  test('a response schema mismatch keeps its code', () => {
    const { result } = setupTest();
    const code = 'core.fetch.schema_mismatch';

    act(() => {
      result.current.notifyError(getError({ statusCode: 502, message: { code, text: 'failed' } }));
    });

    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.message).toBe(code);
  });

  test('options override the generic message arguments of a 5xx', () => {
    const { result } = setupTest();

    act(() => {
      result.current.notifyError(buildStatusError({ statusCode: 500 }), {
        messageArgs: { name: 'override' },
      });
    });

    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.message).toBe('ra.notification.http_error');
    expect(notification?.notificationOptions).toEqual({ messageArgs: { name: 'override' } });
  });
});

const CATALOGUE = {
  ...englishMessages,
  server: {
    closed: 'The service is closed for maintenance',
    wait: 'Back in %{minutes} minutes',
    jobs: '%{smart_count} job |||| %{smart_count} jobs',
    // The error keeps its code in lower case, so a key with a capital is never found.
    ['plural_words']: 'One job is waiting |||| Jobs are waiting',
    dotted: 'Hello %{user.name}',
    nested: { child: 'A child sentence' },
    count: 5,
    empty: '',
  },
  'flat.server.code': 'A flat sentence',
};

const buildI18n = () => {
  return new DefaultI18nProvider({
    languages: [
      { locale: 'en', name: 'English' },
      { locale: 'vi', name: 'Tiếng Việt' },
    ],
    i18nSources: {
      en: CATALOGUE,
      vi: { ...vietnameseMessages, server: { closed: 'Dịch vụ đang bảo trì' } },
    },
    locale: { persist: { use: false } },
  }).value(new Container());
};

const setupWithCatalogue = (i18nProvider: I18nProvider = buildI18n()) => {
  const wrapper = ({ children }: IWrapperProps) => {
    return React.createElement(I18nContextProvider, {
      value: i18nProvider,
      children: React.createElement(NotificationContextProvider, null, children),
    });
  };

  return renderHook(
    () => {
      return { notifyError: useNotifyError(), notificationContext: useNotificationContext() };
    },
    { wrapper },
  );
};

const failure = (opts: { statusCode: number; code: string; args?: Record<string, unknown> }) => {
  return getError({
    statusCode: opts.statusCode,
    message: { code: opts.code, text: 'The server text', args: opts.args },
  });
};

/** What one call hands to react-admin's `notify`. */
const notified = (opts: {
  error: TNotifyError;
  options?: Parameters<ReturnType<typeof useNotifyError>>[1];
  i18nProvider?: I18nProvider;
}) => {
  const { result, unmount } = setupWithCatalogue(opts.i18nProvider);

  act(() => {
    result.current.notifyError(opts.error, opts.options);
  });

  const [notification] = result.current.notificationContext.notifications;
  unmount();

  return {
    message: notification?.message,
    type: notification?.type,
    options: notification?.notificationOptions,
  };
};

const GENERIC = 'ra.notification.http_error';

describe('useNotifyError with a message catalogue', () => {
  test('a 503 whose code has a sentence notifies the code, for react-admin to translate', () => {
    expect(notified({ error: failure({ statusCode: 503, code: 'server.closed' }) })).toEqual({
      message: 'server.closed',
      type: 'error',
      options: { messageArgs: {} },
    });
  });

  test.each(['flat.server.code', 'server.nested.child'])('%s has a sentence', (code) => {
    expect(notified({ error: failure({ statusCode: 500, code }) }).message).toBe(code);
  });

  test.each(['server.unknown', 'server.nested', 'server.count', 'server.empty'])(
    '%s has no sentence: the generic message',
    (code) => {
      expect(notified({ error: failure({ statusCode: 500, code }) })).toEqual({
        message: GENERIC,
        type: 'error',
        options: {},
      });
    },
  );

  test('a server that sends a text as the code gets the generic message', () => {
    const error = failure({ statusCode: 500, code: 'server.closed' });
    Reflect.set(error.normalized, 'code', 'The service is closed for maintenance');

    expect(notified({ error }).message).toBe(GENERIC);
  });

  test.each<[string, string, Record<string, unknown> | undefined]>([
    ['no arguments', 'server.wait', undefined],
    ['empty arguments', 'server.wait', {}],
    ['another argument only', 'server.wait', { hours: 1 }],
    ['a null value', 'server.wait', { minutes: null }],
    ['a null value it does not use', 'server.closed', { unused: null }],
    ['an argument named _', 'server.closed', { ['_']: 'The server text' }],
    ['an object value', 'server.wait', { minutes: { value: 1 } }],
    ['an array value', 'server.wait', { minutes: [1, 2] }],
    ['an object beside the filled one', 'server.wait', { minutes: 1, more: {} }],
    ['a value that holds %{', 'server.wait', { minutes: '%{hours}' }],
    ['a value that holds ||||', 'server.wait', { minutes: '1 |||| 2' }],
    ['a dotted token left unfilled', 'server.dotted', {}],
    ['plural forms and no count', 'server.jobs', {}],
    ['plural forms with no token and no count', 'server.plural_words', {}],
  ])('a sentence with %s is not complete', (_name, code, args) => {
    expect(notified({ error: failure({ statusCode: 503, code, args }) }).message).toBe(GENERIC);
  });

  test.each<[string, Record<string, unknown>]>([
    ['server.wait', { minutes: 0 }],
    ['server.wait', { minutes: 'five' }],
    ['server.dotted', { 'user.name': 'An' }],
    ['server.jobs', { ['smart_count']: 0 }],
    ['server.jobs', { ['smart_count']: 1 }],
    ['server.jobs', { ['smart_count']: 2 }],
    ['server.plural_words', { ['smart_count']: 2 }],
  ])('%s filled by %p is shown with those arguments', (code, args) => {
    expect(notified({ error: failure({ statusCode: 503, code, args }) })).toEqual({
      message: code,
      type: 'error',
      options: { messageArgs: args },
    });
  });

  // react-admin shows `_` for a key its catalogue lacks: a text of the server must never get there.
  test('a code with no sentence and an _ of the server gets the generic message, with no arguments', () => {
    const error = failure({
      statusCode: 500,
      code: 'server.unknown',
      args: { ['_']: 'The server text' },
    });

    expect(notified({ error })).toEqual({ message: GENERIC, type: 'error', options: {} });
  });

  test('an _ of the app in messageArgs changes nothing in the choice, and reaches react-admin', () => {
    const options = { messageArgs: { ['_']: 'Text of the app' } };
    const shown = notified({ error: failure({ statusCode: 503, code: 'server.closed' }), options });
    const missing = notified({
      error: failure({ statusCode: 503, code: 'server.unknown' }),
      options,
    });

    expect(shown).toEqual({ message: 'server.closed', type: 'error', options });
    expect(missing).toEqual({ message: GENERIC, type: 'error', options });
  });

  test('a code is read in lower case, as the error keeps it', () => {
    const error = failure({ statusCode: 503, code: 'Server.Closed' });

    expect(error.normalized.code).toBe('server.closed');
    expect(notified({ error }).message).toBe('server.closed');
  });

  test('messageArgs of the options complete a sentence, and the other options pass through', () => {
    const error = failure({ statusCode: 503, code: 'server.wait' });

    expect(
      notified({
        error,
        options: { type: 'warning', autoHideDuration: 5000, messageArgs: { minutes: 2 } },
      }),
    ).toEqual({
      message: 'server.wait',
      type: 'warning',
      options: { autoHideDuration: 5000, messageArgs: { minutes: 2 } },
    });
  });

  test.each([{ messageArgs: {} }, { messageArgs: undefined }])(
    'options %p replace the arguments of the error, so the sentence is not complete',
    (options) => {
      const error = failure({ statusCode: 503, code: 'server.wait', args: { minutes: 2 } });

      expect(notified({ error, options }).message).toBe(GENERIC);
    },
  );

  test('reads the catalogue of the locale in use, and its fallback', async () => {
    const i18nProvider = buildI18n();
    await i18nProvider.changeLocale('vi');
    const own = failure({ statusCode: 503, code: 'server.closed' });
    const fallback = failure({ statusCode: 503, code: 'server.wait', args: { minutes: 1 } });

    expect(notified({ error: own, i18nProvider }).message).toBe('server.closed');
    expect(notified({ error: fallback, i18nProvider }).message).toBe('server.wait');
    expect(i18nProvider.translate('server.closed')).toBe('Dịch vụ đang bảo trì');
  });

  test('a code with no sentence logs no missing translation', () => {
    const logged = spyOn(
      LoggerFactory.getLogger(['DefaultI18nProvider']),
      'warn',
    ).mockImplementation(() => {
      return undefined;
    });

    try {
      const i18nProvider = buildI18n();
      logged.mockClear();

      notified({ error: failure({ statusCode: 500, code: 'server.unknown' }), i18nProvider });

      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  test('a provider that answers the key for a missing one gives the generic message', () => {
    const i18nProvider: I18nProvider = {
      translate: (key: string) => {
        return key;
      },
      changeLocale: () => {
        return Promise.resolve();
      },
      getLocale: () => {
        return 'en';
      },
    };
    const error = failure({ statusCode: 500, code: 'server.closed' });

    expect(notified({ error, i18nProvider }).message).toBe(GENERIC);
  });

  test('a provider object built on each render answers a new function on each render', () => {
    const provider = buildI18n();
    const { result, rerender } = renderHook(
      () => {
        return useNotifyError();
      },
      {
        wrapper: ({ children }: IWrapperProps) => {
          return React.createElement(I18nContextProvider, {
            value: { ...provider },
            children: React.createElement(NotificationContextProvider, null, children),
          });
        },
      },
    );
    const first = result.current;

    rerender();

    expect(result.current).not.toBe(first);
  });

  test('a 400 keeps its code and arguments', () => {
    const error = failure({ statusCode: 400, code: 'server.wait', args: { minutes: 3 } });

    expect(notified({ error })).toEqual({
      message: 'server.wait',
      type: 'error',
      options: { messageArgs: { minutes: 3 } },
    });
  });

  test.each([500, 400])('a %i with no normalized part shows the generic message', (statusCode) => {
    const error = failure({ statusCode, code: 'server.closed' });
    Reflect.deleteProperty(error, 'normalized');

    expect(notified({ error }).message).toBe(GENERIC);
  });

  test('a 500 whose code is an empty string shows the generic message', () => {
    const error = failure({ statusCode: 500, code: 'server.closed' });
    Reflect.set(error.normalized, 'code', '');

    expect(notified({ error }).message).toBe(GENERIC);
  });

  test('returns the same function on every render of one locale', () => {
    const { result, rerender } = setupWithCatalogue();
    const first = result.current.notifyError;

    rerender();

    expect(result.current.notifyError).toBe(first);
  });
});

describe('useNotifyError with a failure that is no ApplicationError', () => {
  // A `catch` hands the hook whatever was thrown.
  const notifiedBy = (opts: { thrown: unknown; options?: { type: 'warning' } }) => {
    const { result, unmount } = setupWithCatalogue();

    act(() => {
      Reflect.apply(result.current.notifyError, undefined, [opts.thrown, opts.options]);
    });

    const notifications = result.current.notificationContext.notifications.map((item) => {
      return {
        message: item.message,
        type: item.type,
      };
    });
    unmount();

    return notifications;
  };

  test.each<[string, unknown]>([
    ['a network TypeError', new TypeError('Failed to fetch')],
    ['a TimeoutError', new DOMException('signal timed out', 'TimeoutError')],
    ['an Error of the application, an abort(new Error()) reason included', new Error('boom')],
  ])('%s shows the generic message', (_name, thrown) => {
    expect(notifiedBy({ thrown })).toEqual([{ message: GENERIC, type: 'error' }]);
  });

  test.each<[string, unknown]>([
    ['only a status of 500', { statusCode: 500 }],
    ['a status of 503 and a message', { statusCode: 503, message: 'x' }],
    ['a status of 500 and an empty normalized part', { statusCode: 500, normalized: {} }],
    ['a status of 500 and an empty code', { statusCode: 500, normalized: { code: '' } }],
  ])('a failure with %s shows the generic message', (_name, thrown) => {
    expect(notifiedBy({ thrown })).toEqual([{ message: GENERIC, type: 'error' }]);
  });

  test.each<[string, unknown]>([
    ['a number', 5],
    ['an object', {}],
  ])('a 400 whose code is %s is read as no code', (_name, code) => {
    expect(notifiedBy({ thrown: { statusCode: 400, normalized: { code } } })).toEqual([]);
  });

  test('every option reaches the notification', () => {
    const { result } = setupWithCatalogue();
    const options = { messageArgs: { name: 'x' }, autoHideDuration: 5000 };

    act(() => {
      Reflect.apply(result.current.notifyError, undefined, [new Error('boom'), options]);
    });

    const [notification] = result.current.notificationContext.notifications;
    expect(notification?.notificationOptions).toEqual(options);
  });

  test('options.type applies', () => {
    const thrown = new TypeError('Failed to fetch');

    expect(notifiedBy({ thrown, options: { type: 'warning' } })).toEqual([
      { message: GENERIC, type: 'warning' },
    ]);
  });

  test.each<[string, unknown]>([
    ['the AbortError of an abort', new DOMException('aborted', 'AbortError')],
    ['an Error named AbortError', Object.assign(new Error('aborted'), { name: 'AbortError' })],
    ['a text as the abort reason', 'left the page'],
    ['nothing', undefined],
  ])('%s shows nothing', (_name, thrown) => {
    expect(notifiedBy({ thrown })).toEqual([]);
  });
});
