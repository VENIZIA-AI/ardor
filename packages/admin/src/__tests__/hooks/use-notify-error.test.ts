import React from 'react';
import { describe, test, expect } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { Container, getError } from '@venizia/ignis-inversion';
import {
  I18nContextProvider,
  type I18nProvider,
  NotificationContextProvider,
  useNotificationContext,
} from 'ra-core';
import { englishMessages, vietnameseMessages } from '@/common/locales';
import { useNotifyError } from '@/hooks/use-notify-error';
import { DefaultI18nProvider } from '@/providers/i18n';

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
    plural_words: 'One job is waiting |||| Jobs are waiting',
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
  test('a 503 whose code has a sentence shows the generic message', () => {
    expect(notified({ error: failure({ statusCode: 503, code: 'server.closed' }) })).toEqual({
      message: GENERIC,
      type: 'error',
      options: {},
    });
  });

  test('a 400 keeps its code and arguments', () => {
    const error = failure({ statusCode: 400, code: 'server.wait', args: { minutes: 3 } });

    expect(notified({ error })).toEqual({
      message: 'server.wait',
      type: 'error',
      options: { messageArgs: { minutes: 3 } },
    });
  });

  test.each([
    [500, GENERIC],
    [400, undefined],
  ])('a %i with no normalized part notifies %p', (statusCode, message) => {
    const error = failure({ statusCode, code: 'server.closed' });
    Reflect.deleteProperty(error, 'normalized');

    expect(notified({ error }).message).toBe(message);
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
