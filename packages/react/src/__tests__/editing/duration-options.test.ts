import { useCopyToClipboard } from '#src/browser/use-copy-to-clipboard';
import { useStoredState } from '#src/browser/use-stored-state';
import { useAutosave } from '#src/editing/use-autosave';
import { useDebounce } from '#src/editing/use-debounce';
import { cleanup, renderHook } from '@testing-library/react';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, test } from 'bun:test';

// A JavaScript caller, or a cast, can hand a bare number where an IDuration is typed.
const BARE = 5000 as unknown as IDuration;

const NEGATIVE = { value: -5, unit: 'millisecond' } as unknown as IDuration;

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
    test(`${name} names its own option and refuses a negative value`, () => {
      const run = hooks[name];

      expect(() => {
        return renderHook(() => {
          return run?.(NEGATIVE);
        });
      }).toThrow(option);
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
