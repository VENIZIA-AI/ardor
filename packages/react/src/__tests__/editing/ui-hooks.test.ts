import { type IUseAutosaveOptions, useAutosave } from '#src/editing/use-autosave';
import { type IUseBeforeUnloadOptions, useBeforeUnload } from '#src/editing/use-before-unload';
import { useConfirm } from '#src/editing/use-confirm';
import { type IUseDebounceOptions, useDebounce } from '#src/editing/use-debounce';
import { act, renderHook } from '@testing-library/react';
import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { afterEach, beforeEach, describe, expect, jest, mock, test } from 'bun:test';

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
