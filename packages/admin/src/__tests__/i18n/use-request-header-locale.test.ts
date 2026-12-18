import { HTTP } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import React from 'react';
import { CoreAdminContext, useLocaleState } from 'ra-core';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, renderHook } from '@testing-library/react';

import { useRequestHeaderLocale } from '#src/i18n/use-request-header-locale';
import { BaseHelper } from '@venizia/ignis-helpers/core';
import { CoreBindings } from '@venizia/ardor-kernel';
import { ApplicationContext } from '@venizia/ardor-react';
import { BindingKeys, Container } from '@venizia/ignis-inversion';

interface IWrapperProps {
  children?: React.ReactNode;
}

interface ICreateTestHarnessOptions {
  expectedLocale?: string;
}

interface ITestHarness {
  container: Container;
  expectedLocale: string;
  setHeadersMock: ReturnType<typeof mock>;
  wrapper: (props: IWrapperProps) => React.ReactElement;
}

const createTestHarness = (opts: ICreateTestHarnessOptions): ITestHarness => {
  const expectedLocale = opts.expectedLocale ?? 'en';
  const container = new Container();
  const setHeadersMock = mock((_opts: { headers: Record<string, string> }) => {
    return undefined;
  });

  const fakeNetworkService = {
    setHeaders: setHeadersMock,
  };

  const fakeDataProvider = {
    getNetworkService: () => {
      return fakeNetworkService;
    },
  };

  container
    .bind({ key: BindingKeys.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
    .toValue(fakeDataProvider);

  const testI18nProvider = {
    translate: (key: string): string => {
      return key;
    },
    changeLocale: (_locale: string): Promise<void> => {
      return Promise.resolve();
    },
    getLocale: (): string => {
      return expectedLocale;
    },
  };

  const wrapper = (props: IWrapperProps): React.ReactElement => {
    return React.createElement(
      ApplicationContext.Provider,
      {
        value: {
          container,
          logger: new BaseHelper({ scope: 'test' }).logger,
        },
      },
      React.createElement(
        MemoryRouter,
        {},
        React.createElement(
          CoreAdminContext,
          {
            i18nProvider: testI18nProvider,
          },
          props.children,
        ),
      ),
    );
  };

  return {
    container,
    expectedLocale,
    setHeadersMock,
    wrapper,
  };
};

describe('useRequestHeaderLocale', () => {
  afterEach(() => {
    cleanup();
  });

  test('reads current ra-core locale and sets x-locale header on default rest data provider network service on mount', () => {
    const harness = createTestHarness({});

    renderHook(
      () => {
        useRequestHeaderLocale();
      },
      {
        wrapper: harness.wrapper,
      },
    );

    expect(harness.setHeadersMock).toHaveBeenCalledTimes(1);
    expect(harness.setHeadersMock).toHaveBeenCalledWith({
      headers: { [HTTP.Headers.LOCALE]: harness.expectedLocale },
    });
    expect(harness.setHeadersMock).toHaveBeenCalledWith({
      headers: { 'x-locale': harness.expectedLocale },
    });
  });

  test('falls back to x-locale header when an empty string key option is provided', () => {
    const harness = createTestHarness({});

    renderHook(
      () => {
        useRequestHeaderLocale({ key: '' });
      },
      {
        wrapper: harness.wrapper,
      },
    );

    expect(harness.setHeadersMock).toHaveBeenCalledTimes(1);
    expect(harness.setHeadersMock).toHaveBeenCalledWith({
      headers: { 'x-locale': harness.expectedLocale },
    });
  });

  test('uses custom key option instead of x-locale when key is provided', () => {
    const harness = createTestHarness({});

    renderHook(
      () => {
        useRequestHeaderLocale({ key: 'x-custom-locale' });
      },
      {
        wrapper: harness.wrapper,
      },
    );

    expect(harness.setHeadersMock).toHaveBeenCalledTimes(1);
    expect(harness.setHeadersMock).toHaveBeenCalledWith({
      headers: { 'x-custom-locale': harness.expectedLocale },
    });
    expect(harness.setHeadersMock).not.toHaveBeenCalledWith({
      headers: { 'x-locale': harness.expectedLocale },
    });
  });

  test('updates headers when key option changes across renders', () => {
    const harness = createTestHarness({});

    const { rerender } = renderHook(
      (props: { key?: string }) => {
        useRequestHeaderLocale(props);
      },
      {
        initialProps: { key: 'x-first-locale' },
        wrapper: harness.wrapper,
      },
    );

    expect(harness.setHeadersMock).toHaveBeenCalledTimes(1);
    expect(harness.setHeadersMock).toHaveBeenCalledWith({
      headers: { 'x-first-locale': harness.expectedLocale },
    });

    rerender({ key: 'x-second-locale' });

    expect(harness.setHeadersMock).toHaveBeenLastCalledWith({
      headers: { 'x-second-locale': harness.expectedLocale },
    });
  });

  test('sets the header again with the new locale when the locale changes', async () => {
    const harness = createTestHarness({});

    const { result } = renderHook(
      () => {
        useRequestHeaderLocale();

        return useLocaleState();
      },
      { wrapper: harness.wrapper },
    );

    expect(harness.setHeadersMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      const [, setLocale] = result.current;
      setLocale('vi');
    });

    expect(harness.setHeadersMock).toHaveBeenLastCalledWith({ headers: { 'x-locale': 'vi' } });
  });

  test('sets the locale header once, however many times the component renders', () => {
    const harness = createTestHarness({});

    const { rerender } = renderHook(
      () => {
        useRequestHeaderLocale();
      },
      { wrapper: harness.wrapper },
    );

    rerender();
    rerender();

    expect(harness.setHeadersMock).toHaveBeenCalledTimes(1);
  });
});
