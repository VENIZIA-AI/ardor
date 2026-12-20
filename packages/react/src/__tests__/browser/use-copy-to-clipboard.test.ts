import {
  type IUseCopyToClipboardOptions,
  useCopyToClipboard,
} from '#src/browser/use-copy-to-clipboard';
import { act, cleanup, renderHook } from '@testing-library/react';
import { FakeClipboard } from '@venizia/ardor-kernel/testing';
import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';

const millis = (value: number): IDuration => {
  return { value, unit: DurationUnits.MILLISECOND };
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

describe('useCopyToClipboard isCopied', () => {
  const originalClipboard: Clipboard | undefined = navigator.clipboard;
  const RESET_MS = 1500;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const setClipboard = (writeText: ((text: string) => Promise<void>) | undefined) => {
    Object.defineProperty(navigator, 'clipboard', {
      value: writeText ? { writeText } : undefined,
      configurable: true,
      writable: true,
    });
  };

  const copyOnce = async (copy: () => Promise<boolean>) => {
    await act(async () => {
      await copy();
    });
  };

  beforeEach(() => {
    setClipboard(async () => {});
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
      writable: true,
    });
  });

  test('the removed resetMs key is a type error', () => {
    // @ts-expect-error resetMs was replaced by reset
    const options: IUseCopyToClipboardOptions = { resetMs: 1 };

    expect(options.reset).toBeUndefined();
  });

  test('isCopied is false at first, true after a copy, and stays true without reset', async () => {
    const { result } = renderHook(() => {
      return useCopyToClipboard();
    });
    expect(result.current.isCopied).toBe(false);

    await copyOnce(() => {
      return result.current.copy({ value: 'a' });
    });
    expect(result.current.isCopied).toBe(true);

    await advance(60_000);
    expect(result.current.isCopied).toBe(true);
  });

  test('isCopied goes back to false after reset', async () => {
    const { result } = renderHook(() => {
      return useCopyToClipboard({ reset: millis(RESET_MS) });
    });

    await copyOnce(() => {
      return result.current.copy({ value: 'a' });
    });
    await advance(RESET_MS - 1);
    expect(result.current.isCopied).toBe(true);

    await advance(1);
    expect(result.current.isCopied).toBe(false);
  });

  test('a second copy restarts the timer', async () => {
    const { result } = renderHook(() => {
      return useCopyToClipboard({ reset: millis(RESET_MS) });
    });

    await copyOnce(() => {
      return result.current.copy({ value: 'a' });
    });
    await advance(RESET_MS - 500);
    await copyOnce(() => {
      return result.current.copy({ value: 'b' });
    });
    await advance(RESET_MS - 500);
    expect(result.current.isCopied).toBe(true);

    await advance(500);
    expect(result.current.isCopied).toBe(false);
  });

  test('a refused copy sets isCopied to false and ends the timer of the copy before', async () => {
    const started = spyOn(globalThis, 'setTimeout');
    const ended = spyOn(globalThis, 'clearTimeout');
    const warn = spyOn(LoggerFactory.getLogger(['useCopyToClipboard']), 'warn').mockImplementation(
      () => {
        return undefined;
      },
    );
    const { result } = renderHook(() => {
      return useCopyToClipboard({ reset: millis(RESET_MS) });
    });
    await copyOnce(() => {
      return result.current.copy({ value: 'a' });
    });
    const call = started.mock.calls.findIndex(([, delay]) => {
      return delay === RESET_MS;
    });
    const timer = started.mock.results[call]?.value;
    expect(call).toBeGreaterThanOrEqual(0);

    setClipboard(undefined);
    await copyOnce(() => {
      return result.current.copy({ value: 'b' });
    });

    expect(result.current.isCopied).toBe(false);
    expect(ended).toHaveBeenLastCalledWith(timer);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[copy] The clipboard did not take the text'),
    );
  });

  test('a reset of 0 or less starts no timer', async () => {
    const started = spyOn(globalThis, 'setTimeout');
    const zero = renderHook(() => {
      return useCopyToClipboard({ reset: millis(0) });
    });
    const negative = renderHook(() => {
      return useCopyToClipboard({ reset: millis(-5) });
    });

    await copyOnce(() => {
      return zero.result.current.copy({ value: 'a' });
    });
    await copyOnce(() => {
      return negative.result.current.copy({ value: 'a' });
    });

    expect(
      started.mock.calls.filter(([, delay]) => {
        return delay === 0 || delay === -5;
      }),
    ).toEqual([]);
    expect(zero.result.current.isCopied).toBe(true);
    expect(negative.result.current.isCopied).toBe(true);
  });

  test('unmount clears the timer', async () => {
    const before = jest.getTimerCount();
    const { result, unmount } = renderHook(() => {
      return useCopyToClipboard({ reset: millis(RESET_MS) });
    });
    await copyOnce(() => {
      return result.current.copy({ value: 'a' });
    });
    expect(jest.getTimerCount()).toBe(before + 1);

    unmount();

    expect(jest.getTimerCount()).toBe(before);
  });

  test('a copy that resolves after the unmount still resolves with its result and throws nothing', async () => {
    let finish: () => void = () => {};

    setClipboard(() => {
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    const { result, unmount } = renderHook(() => {
      return useCopyToClipboard({ reset: millis(RESET_MS) });
    });
    const pending = result.current.copy({ value: 'a' });

    unmount();
    finish();

    const result2 = await pending;
    expect(result2).toBe(true);
  });

  test('copy keeps its identity between renders and after a copy', async () => {
    const { result, rerender } = renderHook(() => {
      return useCopyToClipboard({ reset: millis(RESET_MS) });
    });
    const before = result.current.copy;

    rerender();
    await copyOnce(() => {
      return result.current.copy({ value: 'a' });
    });

    expect(result.current.copy).toBe(before);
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

describe('useCopyToClipboard logs through the application logger', () => {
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
