import React from 'react';

import { App } from '@venizia/ardor-kernel';
import { DurationMultipliers, type IDuration } from '@venizia/ignis-helpers/common';

/** The value `useDebounce` follows, how long it waits, and when it runs. */
export interface IUseDebounceOptions<TValue> {
  /** The value to follow; the output changes once it has been still for `delay`. */
  value: TValue;
  /** How long to wait after the last change. @default 500 milliseconds */
  delay?: IDuration;
  /** @default true */
  enabled?: boolean;
}

/** The settled value of `useDebounce`. */
export interface IUseDebounceReturn<TValue> {
  /** The last `value` that stayed unchanged for `delay`; the first `value` until then. */
  debouncedValue: TValue;
}

/**
 * Follows `value` after it has stopped changing for `delay`. Outside a browser, or when not `enabled`, it never updates.
 */
export const useDebounce = <TValue>(
  opts: IUseDebounceOptions<TValue>,
): IUseDebounceReturn<TValue> => {
  const { value, enabled = true } = opts;
  const delayMs =
    opts.delay === undefined
      ? App.DEFAULT_DEBOUNCE_TIME
      : DurationMultipliers.requireMilliseconds({
          duration: opts.delay,
          name: 'useDebounce delay',
        });

  const [debouncedValue, setDebouncedValue] = React.useState<TValue>(value);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !enabled) {
      return () => {};
    }

    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs, enabled]);

  return { debouncedValue };
};
