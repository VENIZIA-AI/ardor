import React from 'react';

import { useCopyToClipboard } from '#src/browser/use-copy-to-clipboard';
import { type IUseAutosaveOptions, useAutosave } from '#src/editing/use-autosave';
import { type IUseBeforeUnloadOptions, useBeforeUnload } from '#src/editing/use-before-unload';
import { useConfirm } from '#src/editing/use-confirm';
import { type IUseDebounceOptions, useDebounce } from '#src/editing/use-debounce';
import { DispatchHook } from '#src/redux/use-app-dispatch';
import { SelectorHook } from '#src/redux/use-app-selector';
import { useWindowDimensions } from '#src/viewport/use-window-dimensions';
import { configureStore, createSlice, type Dispatch, type UnknownAction } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import { FakeClipboard } from '@venizia/ardor-kernel/testing';
import { DurationUnits, type IDuration, type TNullable } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { afterEach, beforeEach, describe, expect, jest, mock, spyOn, test } from 'bun:test';
import { Provider } from 'react-redux';

const millis = (value: number): IDuration => {
  return { value, unit: DurationUnits.MILLISECOND };
};

// A fake clock, not a sleep: the debounce fires when the test says so, on any runner.
const useFakeClock = (): void => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });
};

const advance = async ({ ms }: { ms: number }): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

describe('useDebounce', () => {
  useFakeClock();

  test('returns the initial value immediately and the new value only after delay', async () => {
    const { result, rerender } = renderHook(
      ({ value, delay }: { value: string; delay: number }) => {
        return useDebounce({ value, delay: millis(delay) });
      },
      { initialProps: { value: 'initial', delay: 20 } },
    );

    expect(result.current.debouncedValue).toBe('initial');

    rerender({ value: 'updated', delay: 20 });
    expect(result.current.debouncedValue).toBe('initial');

    await advance({ ms: 40 });

    expect(result.current.debouncedValue).toBe('updated');
  });

  test('does not update debounced value when enabled is false', async () => {
    const { result, rerender } = renderHook(
      (opts: IUseDebounceOptions<string>) => {
        return useDebounce(opts);
      },
      { initialProps: { value: 'initial', delay: millis(20), enabled: false } },
    );

    expect(result.current.debouncedValue).toBe('initial');

    rerender({ value: 'updated', delay: millis(20), enabled: false });

    await advance({ ms: 40 });

    expect(result.current.debouncedValue).toBe('initial');
  });
});

describe('useAutosave', () => {
  useFakeClock();

  test('does not call onSave on the first render', () => {
    const onSaveMock = mock((_data: string) => {});

    renderHook(() => {
      return useAutosave({
        data: 'first-render-value',
        onSave: onSaveMock,
        interval: millis(20),
      });
    });

    expect(onSaveMock).not.toHaveBeenCalled();
  });

  test('calls onSave with the debounced value after a change', async () => {
    const onSaveMock = mock((_data: string) => {});

    const { rerender } = renderHook(
      ({ data }: { data: string }) => {
        return useAutosave({
          data,
          onSave: onSaveMock,
          interval: millis(20),
        });
      },
      { initialProps: { data: 'initial' } },
    );

    rerender({ data: 'modified' });
    expect(onSaveMock).not.toHaveBeenCalled();

    await advance({ ms: 40 });

    expect(onSaveMock).toHaveBeenCalledTimes(1);
    expect(onSaveMock).toHaveBeenCalledWith('modified');
  });

  test('does not call onSave when enabled is false', async () => {
    const onSaveMock = mock((_data: string) => {});

    const { rerender } = renderHook(
      (opts: IUseAutosaveOptions<string, void>) => {
        return useAutosave(opts);
      },
      {
        initialProps: {
          data: 'initial',
          onSave: onSaveMock,
          interval: millis(20),
          enabled: false,
        },
      },
    );

    rerender({
      data: 'modified',
      onSave: onSaveMock,
      interval: millis(20),
      enabled: false,
    });

    await advance({ ms: 40 });

    expect(onSaveMock).not.toHaveBeenCalled();
  });

  test('calls onSave on unmount with the last value when enableSaveOnUnmount is true', () => {
    const onSaveMock = mock((_data: string) => {});

    const { rerender, unmount } = renderHook(
      ({ data }: { data: string }) => {
        return useAutosave({
          data,
          onSave: onSaveMock,
          interval: millis(20),
          enableSaveOnUnmount: true,
        });
      },
      { initialProps: { data: 'initial' } },
    );

    rerender({ data: 'latest-before-unmount' });
    expect(onSaveMock).not.toHaveBeenCalled();

    unmount();

    expect(onSaveMock).toHaveBeenCalledTimes(1);
    expect(onSaveMock).toHaveBeenCalledWith('latest-before-unmount');
  });
});

describe('useConfirm', () => {
  test('confirm sets message and resolves true after handleConfirm', async () => {
    const { result } = renderHook(() => {
      return useConfirm();
    });

    expect(result.current.message).toBeUndefined();

    let confirmPromise: Promise<boolean> | undefined;
    act(() => {
      confirmPromise = result.current.confirm({ message: 'Are you sure?' });
    });

    expect(result.current.message).toBe('Are you sure?');

    act(() => {
      result.current.handleConfirm();
    });

    const isConfirmed = await confirmPromise;
    expect(isConfirmed).toBe(true);
    expect(result.current.message).toBeUndefined();
  });

  test('confirm sets message and resolves false after handleAbort', async () => {
    const { result } = renderHook(() => {
      return useConfirm();
    });

    let abortPromise: Promise<boolean> | undefined;
    act(() => {
      abortPromise = result.current.confirm({ message: 'Cancel operation?' });
    });

    expect(result.current.message).toBe('Cancel operation?');

    act(() => {
      result.current.handleAbort();
    });

    const isConfirmed = await abortPromise;
    expect(isConfirmed).toBe(false);
    expect(result.current.message).toBeUndefined();
  });

  test('handleClose clears the message without resolving confirm promise', () => {
    const { result } = renderHook(() => {
      return useConfirm();
    });
    let pending: Promise<boolean> | undefined;

    act(() => {
      // The promise stays pending on purpose: the test only closes the prompt.
      pending = result.current.confirm({ message: 'Dismissable prompt' });
    });

    expect(pending).toBeInstanceOf(Promise);
    expect(result.current.message).toBe('Dismissable prompt');

    act(() => {
      result.current.handleClose();
    });

    expect(result.current.message).toBeUndefined();
  });
});

describe('useCopyToClipboard', () => {
  const originalClipboard: Clipboard | undefined = navigator.clipboard;

  const watchWarn = () => {
    return spyOn(LoggerFactory.getLogger(['useCopyToClipboard']), 'warn').mockImplementation(() => {
      return undefined;
    });
  };

  let warn: ReturnType<typeof watchWarn>;

  beforeEach(() => {
    warn = watchWarn();
  });

  afterEach(() => {
    warn.mockRestore();
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
      writable: true,
    });
  });

  test('resolves true and writes text when navigator.clipboard.writeText exists', async () => {
    const clipboard = new FakeClipboard();
    clipboard.install();

    const { result } = renderHook(() => {
      return useCopyToClipboard();
    });

    let copyResult: boolean = false;
    await act(async () => {
      const result2 = await result.current.copy({ value: 'ARDOR text' });
      copyResult = result2;
    });

    expect(copyResult).toBe(true);
    expect(clipboard.written).toEqual(['ARDOR text']);
    expect(warn).not.toHaveBeenCalled();
  });

  test('resolves false when navigator.clipboard is absent', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const { result } = renderHook(() => {
      return useCopyToClipboard();
    });

    let copyResult: boolean = true;
    await act(async () => {
      const result2 = await result.current.copy({ value: 'IGNIS text' });
      copyResult = result2;
    });

    expect(copyResult).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[copy] The clipboard did not take the text'),
    );
  });

  test('resolves false, and does not throw, where navigator is not declared', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Reflect.deleteProperty(globalThis, 'navigator');

    try {
      const { result } = renderHook(() => {
        return useCopyToClipboard();
      });

      let isCopied = true;
      await act(async () => {
        const result3 = await result.current.copy({ value: 'server text' });
        isCopied = result3;
      });

      expect(isCopied).toBe(false);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('[copy] The clipboard did not take the text'),
      );
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'navigator', descriptor);
      }
    }
  });
});

describe('useBeforeUnload', () => {
  test('calls preventDefault on beforeunload event by default and when enabled is true', () => {
    const options: IUseBeforeUnloadOptions = { enabled: true };
    const hook = renderHook(() => {
      return useBeforeUnload(options);
    });

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    hook.unmount();
  });

  test('defaults enabled to true when omitted', () => {
    const hook = renderHook(() => {
      return useBeforeUnload({});
    });

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    hook.unmount();
  });

  test('does not call preventDefault on beforeunload event when enabled is false', () => {
    const hook = renderHook(() => {
      return useBeforeUnload({ enabled: false });
    });

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    hook.unmount();
  });
});

describe('useWindowDimensions', () => {
  test('reflects window dimensions and updates on a resize event', () => {
    Object.defineProperty(window, 'innerWidth', {
      value: 1024,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 768,
      configurable: true,
      writable: true,
    });

    const { result } = renderHook(() => {
      return useWindowDimensions();
    });

    expect(result.current).toEqual({ width: 1024, height: 768 });

    act(() => {
      Object.defineProperty(window, 'innerWidth', {
        value: 1440,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(window, 'innerHeight', {
        value: 900,
        configurable: true,
        writable: true,
      });
      window.dispatchEvent(new Event('resize'));
    });

    expect(result.current).toEqual({ width: 1440, height: 900 });
  });
});

interface ICounterState {
  count: number;
  recordedActions: string[];
}

const initialCounterState: ICounterState = {
  count: 0,
  recordedActions: [],
};

const counterSlice = createSlice({
  name: 'counter',
  initialState: initialCounterState,
  reducers: {
    increment: (state) => {
      state.count += 1;
      state.recordedActions.push('increment');
    },
    decrement: (state) => {
      state.count -= 1;
      state.recordedActions.push('decrement');
    },
  },
});

const createCounterStore = () => {
  return configureStore({
    reducer: {
      counter: counterSlice.reducer,
    },
  });
};

type TCounterStore = ReturnType<typeof createCounterStore>;

type TFalsyAction = TNullable<UnknownAction | false>;

type TTestDispatch = Dispatch<UnknownAction> & ((action: TFalsyAction) => UnknownAction);

const createCounterWrapper = ({ store }: { store: TCounterStore }) => {
  return ({ children }: { children?: React.ReactNode }) => {
    return React.createElement(Provider, { store, children });
  };
};

describe('DispatchHook.create', () => {
  const { useAppDispatch, useMultipleAppDispatch } = DispatchHook.create<TTestDispatch>();

  test('useAppDispatch dispatches single action to the store', () => {
    const store = createCounterStore();

    const { result } = renderHook(
      () => {
        return useAppDispatch();
      },
      {
        wrapper: createCounterWrapper({ store }),
      },
    );

    act(() => {
      result.current(counterSlice.actions.increment());
    });

    expect(store.getState().counter.count).toBe(1);
    expect(store.getState().counter.recordedActions).toEqual(['increment']);
  });

  test('useMultipleAppDispatch dispatches every given action in order and skips falsy entries', () => {
    const store = createCounterStore();

    const { result } = renderHook(
      () => {
        return useMultipleAppDispatch();
      },
      {
        wrapper: createCounterWrapper({ store }),
      },
    );

    act(() => {
      result.current(
        counterSlice.actions.increment(),
        undefined,
        counterSlice.actions.increment(),
        null,
        counterSlice.actions.decrement(),
        false,
      );
    });

    expect(store.getState().counter.count).toBe(1);
    expect(store.getState().counter.recordedActions).toEqual([
      'increment',
      'increment',
      'decrement',
    ]);
  });
});

interface ISelectorState {
  data: {
    title: string;
    nested: {
      tag: string;
    };
  };
  tick: number;
}

const initialSelectorState: ISelectorState = {
  data: {
    title: 'ARDOR',
    nested: {
      tag: 'v1',
    },
  },
  tick: 0,
};

const selectorSlice = createSlice({
  name: 'selectorSlice',
  initialState: initialSelectorState,
  reducers: {
    bumpTick: (state) => {
      state.tick += 1;
    },
    setTitle: (state, action: { payload: string }) => {
      state.data.title = action.payload;
    },
    setTag: (state, action: { payload: string }) => {
      state.data.nested.tag = action.payload;
    },
  },
});

const createSelectorStore = () => {
  return configureStore({
    reducer: {
      selectorSlice: selectorSlice.reducer,
    },
  });
};

type TSelectorStore = ReturnType<typeof createSelectorStore>;

type TRootSelectorState = ReturnType<TSelectorStore['getState']>;

const createSelectorWrapper = ({ store }: { store: TSelectorStore }) => {
  return ({ children }: { children?: React.ReactNode }) => {
    return React.createElement(Provider, { store, children });
  };
};

describe('SelectorHook.create', () => {
  const { useShallowEqualSelector, useDeepEqualSelector } =
    SelectorHook.create<TRootSelectorState>();

  test('useShallowEqualSelector returns a stable reference for a shallow-equal object across renders', () => {
    const store = createSelectorStore();

    const selectShallow = (state: TRootSelectorState) => {
      return {
        title: state.selectorSlice.data.title,
      };
    };

    const { result } = renderHook(
      () => {
        return useShallowEqualSelector(selectShallow);
      },
      {
        wrapper: createSelectorWrapper({ store }),
      },
    );

    const firstReference = result.current;
    expect(firstReference).toEqual({ title: 'ARDOR' });

    act(() => {
      store.dispatch(selectorSlice.actions.bumpTick());
    });

    const secondReference = result.current;
    expect(secondReference).toBe(firstReference);

    act(() => {
      store.dispatch(selectorSlice.actions.setTitle('IGNIS'));
    });

    const thirdReference = result.current;
    expect(thirdReference).not.toBe(firstReference);
    expect(thirdReference).toEqual({ title: 'IGNIS' });
  });

  test('useDeepEqualSelector returns a stable reference for a deep-equal object across renders', () => {
    const store = createSelectorStore();

    const selectDeep = (state: TRootSelectorState) => {
      return {
        nested: {
          tag: state.selectorSlice.data.nested.tag,
        },
      };
    };

    const { result } = renderHook(
      () => {
        return useDeepEqualSelector(selectDeep);
      },
      {
        wrapper: createSelectorWrapper({ store }),
      },
    );

    const firstReference = result.current;
    expect(firstReference).toEqual({ nested: { tag: 'v1' } });

    act(() => {
      store.dispatch(selectorSlice.actions.bumpTick());
    });

    const secondReference = result.current;
    expect(secondReference).toBe(firstReference);

    act(() => {
      store.dispatch(selectorSlice.actions.setTag('v2'));
    });

    const thirdReference = result.current;
    expect(thirdReference).not.toBe(firstReference);
    expect(thirdReference).toEqual({ nested: { tag: 'v2' } });
  });
});
