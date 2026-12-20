import { useCopyToClipboard } from '#src/browser/use-copy-to-clipboard';
import { useStoredState } from '#src/browser/use-stored-state';
import { useAutosave } from '#src/editing/use-autosave';
import { useDebounce } from '#src/editing/use-debounce';
import { act, cleanup, renderHook } from '@testing-library/react';
import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, jest, test } from 'bun:test';

// A JavaScript caller, or a cast, can hand a bare number where an IDuration is typed.
const BARE = 5000 as unknown as IDuration;

const BAD_UNIT = { value: 5, unit: 'sec' } as unknown as IDuration;

describe('a duration option that is not an IDuration', () => {
  afterEach(() => {
    cleanup();
  });

  const hooks: Record<string, (duration: IDuration) => unknown> = {
    'useDebounce delay': (duration) => {
      return useDebounce({ value: 1, delay: duration });
    },
    'useAutosave interval': (duration) => {
      return useAutosave({ data: 1, onSave: () => {}, interval: duration });
    },
    'useStoredState writeDelay': (duration) => {
      return useStoredState({
        key: 'k',
        defaultValue: 1,
        storage: 'local',
        writeDelay: duration,
      } as never);
    },
    'useCopyToClipboard reset': (duration) => {
      return useCopyToClipboard({ reset: duration });
    },
  };

  const entries = Object.entries(hooks);

  for (const [name, run] of entries) {
    test(`${name} refuses a bare number`, () => {
      expect(() => {
        return renderHook(() => {
          return run(BARE);
        });
      }).toThrow();
    });

    test(`${name} refuses an unknown unit`, () => {
      expect(() => {
        return renderHook(() => {
          return run(BAD_UNIT);
        });
      }).toThrow();
    });
  }

  const named: Array<[string, string]> = [
    ['useDebounce delay', 'useDebounce delay'],
    ['useAutosave interval', 'useAutosave interval'],
    ['useStoredState writeDelay', 'useStoredState writeDelay'],
    ['useCopyToClipboard reset', 'useCopyToClipboard reset'],
  ];

  for (const [name, option] of named) {
    test(`${name} names its own option`, () => {
      const run = hooks[name];

      expect(() => {
        return renderHook(() => {
          return run?.(BARE);
        });
      }).toThrow(option);
    });

    test(`${name} reads a negative value as before`, () => {
      const run = hooks[name];

      expect(() => {
        return renderHook(() => {
          return run?.({ value: -5, unit: 'millisecond' } as unknown as IDuration);
        });
      }).not.toThrow();
    });

    test(`${name} accepts zero and no value`, () => {
      const run = hooks[name];

      expect(() => {
        return renderHook(() => {
          return run?.({ value: 0, unit: 'millisecond' } as unknown as IDuration);
        });
      }).not.toThrow();
    });
  }
});

describe('useDebounce with a delay of zero', () => {
  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  test('is valid and updates on the next timer tick, not after the default wait', async () => {
    jest.useFakeTimers();

    const { result, rerender } = renderHook(
      (props: { value: number }) => {
        return useDebounce({
          value: props.value,
          delay: { value: 0, unit: DurationUnits.MILLISECOND },
        });
      },
      { initialProps: { value: 1 } },
    );

    rerender({ value: 2 });
    expect(result.current.debouncedValue).toBe(1);

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    expect(result.current.debouncedValue).toBe(2);
  });

  test('a null delay means the default', () => {
    expect(() => {
      return renderHook(() => {
        return useDebounce({ value: 1, delay: null as unknown as IDuration });
      });
    }).not.toThrow();
  });
});
