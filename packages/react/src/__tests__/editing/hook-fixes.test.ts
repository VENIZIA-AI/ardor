import { useCopyToClipboard } from '#src/browser/use-copy-to-clipboard';
import { useAutosave } from '#src/editing/use-autosave';
import { useConfirm } from '#src/editing/use-confirm';
import { useWindowDimensions } from '#src/viewport/use-window-dimensions';
import { act, renderHook } from '@testing-library/react';
import { FakeClipboard } from '@venizia/ardor-kernel/testing';
import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';

const millis = (value: number): IDuration => {
  return { value, unit: DurationUnits.MILLISECOND };
};

describe('useWindowDimensions', () => {
  test('answers 0 x 0 in a render that has no window, then measures the browser', () => {
    const renders: Array<{ width: number; height: number }> = [];

    const { result } = renderHook(() => {
      // Only the render sees no window, the way a server render does.
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
      Reflect.deleteProperty(globalThis, 'window');

      try {
        const dimensions = useWindowDimensions();
        renders.push(dimensions);

        return dimensions;
      } finally {
        if (descriptor) {
          Object.defineProperty(globalThis, 'window', descriptor);
        }
      }
    });

    expect(renders[0]).toEqual({ width: 0, height: 0 });
    expect(result.current).toEqual({ width: window.innerWidth, height: window.innerHeight });
  });
});

describe('useConfirm', () => {
  test('a second confirm resolves the prompt it replaces with false', async () => {
    const { result } = renderHook(() => {
      return useConfirm();
    });

    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    act(() => {
      first = result.current.confirm({ message: 'First?' });
    });
    act(() => {
      second = result.current.confirm({ message: 'Second?' });
    });

    expect(result.current.message).toBe('Second?');
    const result2 = await first;
    expect(result2).toBe(false);

    act(() => {
      return result.current.handleConfirm();
    });
    const result3 = await second;
    expect(result3).toBe(true);
    expect(result.current.message).toBeUndefined();
  });
});

describe('hooks log through the application logger', () => {
  // A fake clock, not a sleep: the debounce fires when the test says so, on any runner.
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('useAutosave reports a failed save through its scoped logger', async () => {
    const consoleSpy = spyOn(console, 'error').mockImplementation(() => {});

    try {
      const onSave = () => {
        return Promise.reject(new Error('save failed'));
      };

      const { rerender, unmount } = renderHook(
        ({ data }) => {
          return useAutosave({ data, onSave, interval: millis(5) });
        },
        { initialProps: { data: 'a' } },
      );
      rerender({ data: 'b' });
      await act(async () => {
        jest.advanceTimersByTime(5);
      });

      expect(consoleSpy).toHaveBeenCalledTimes(1);
      expect(String(consoleSpy.mock.calls[0]?.[0])).toContain('[useAutosave]');
      unmount();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  describe('useAutosave saves only what changed', () => {
    test('a StrictMode remount does not save the first data', async () => {
      const onSave = jest.fn();

      const { unmount } = renderHook(
        () => {
          return useAutosave({ data: 'a', onSave, interval: millis(5), enableSaveOnUnmount: true });
        },
        { reactStrictMode: true },
      );
      await act(async () => {
        jest.advanceTimersByTime(20);
      });
      unmount();

      expect(onSave).not.toHaveBeenCalled();
    });

    test('a hook that is not enabled saves nothing on unmount', () => {
      const onSave = jest.fn();

      const { rerender, unmount } = renderHook(
        ({ data }) => {
          return useAutosave({
            data,
            onSave,
            interval: millis(5),
            enableSaveOnUnmount: true,
            enabled: false,
          });
        },
        { initialProps: { data: 'a' } },
      );
      rerender({ data: 'b' });
      unmount();

      expect(onSave).not.toHaveBeenCalled();
    });

    test('turning enableSaveOnUnmount off does not save while the hook is mounted', () => {
      const onSave = jest.fn();

      const { rerender, unmount } = renderHook(
        ({ data, isOn }) => {
          return useAutosave({
            data,
            onSave,
            interval: millis(5),
            enableSaveOnUnmount: isOn,
          });
        },
        { initialProps: { data: 'a', isOn: true } },
      );
      rerender({ data: 'b', isOn: true });
      rerender({ data: 'b', isOn: false });
      unmount();

      expect(onSave).not.toHaveBeenCalled();
    });

    test('data whose debounced save failed is saved again on unmount', async () => {
      const onSave = jest
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);

      const { rerender, unmount } = renderHook(
        ({ data }) => {
          return useAutosave({ data, onSave, interval: millis(5), enableSaveOnUnmount: true });
        },
        { initialProps: { data: 'a' } },
      );
      rerender({ data: 'b' });
      await act(async () => {
        jest.advanceTimersByTime(20);
        await Promise.resolve();
        await Promise.resolve();
      });
      unmount();

      expect(onSave).toHaveBeenCalledTimes(2);
      expect(onSave).toHaveBeenLastCalledWith('b');
    });

    test('an onSave that throws at once is logged and the value counts as unsaved', async () => {
      const onSave = jest.fn(() => {
        throw new Error('boom');
      });

      const { rerender, unmount } = renderHook(
        ({ data }) => {
          return useAutosave({ data, onSave, interval: millis(5), enableSaveOnUnmount: true });
        },
        { initialProps: { data: 'a' } },
      );
      rerender({ data: 'b' });
      await act(async () => {
        jest.advanceTimersByTime(20);
        await Promise.resolve();
        await Promise.resolve();
      });
      unmount();

      expect(onSave).toHaveBeenCalledTimes(2);
    });

    test('a save whose value settles in the render of a new onSave uses the new onSave', async () => {
      const stale = jest.fn();
      const fresh = jest.fn();

      const { rerender } = renderHook(
        ({ data, onSave }) => {
          return useAutosave({ data, onSave, interval: millis(5) });
        },
        { initialProps: { data: 'a', onSave: stale } },
      );
      rerender({ data: 'b', onSave: stale });
      await act(async () => {
        jest.advanceTimersByTime(20);
        rerender({ data: 'b', onSave: fresh });
        await Promise.resolve();
      });

      expect(stale).not.toHaveBeenCalled();
      expect(fresh).toHaveBeenCalledWith('b');
    });

    test('changed data is saved once on unmount when asked', () => {
      const onSave = jest.fn();

      const { rerender, unmount } = renderHook(
        ({ data }) => {
          return useAutosave({ data, onSave, interval: millis(5), enableSaveOnUnmount: true });
        },
        { initialProps: { data: 'a' } },
      );
      rerender({ data: 'b' });
      unmount();

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith('b');
    });

    test('data that was already saved is not saved again on unmount', async () => {
      const onSave = jest.fn();

      const { rerender, unmount } = renderHook(
        ({ data }) => {
          return useAutosave({ data, onSave, interval: millis(5), enableSaveOnUnmount: true });
        },
        { initialProps: { data: 'a' } },
      );
      rerender({ data: 'b' });
      await act(async () => {
        jest.advanceTimersByTime(5);
      });
      unmount();

      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  test('useCopyToClipboard reports a failure through its scoped logger', async () => {
    const consoleSpy = spyOn(console, 'warn').mockImplementation(() => {});
    const clipboard = new FakeClipboard();
    clipboard.isDenied = true;
    const restore = clipboard.install();

    try {
      const { result } = renderHook(() => {
        return useCopyToClipboard();
      });
      let copied = true;
      await act(async () => {
        const result2 = await result.current.copy({ value: 'x' });
        copied = result2;
      });

      expect(copied).toBe(false);
      expect(consoleSpy).toHaveBeenCalledTimes(1);
      expect(String(consoleSpy.mock.calls[0]?.[0])).toContain('[useCopyToClipboard]');
    } finally {
      restore();
      consoleSpy.mockRestore();
    }
  });
});
