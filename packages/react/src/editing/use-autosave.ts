import React from 'react';

import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { TValueOrPromise } from '@venizia/ignis-inversion';
import { readDuration } from '../browser/read-duration.ts';
import { useDebounce } from './use-debounce.ts';

/** What `useAutosave` saves, through which callback, and when. */
export interface IUseAutosaveOptions<TData, TReturn> {
  /** The value to save; a change starts the `interval` wait. */
  data: TData;
  /** Called with the latest `data` once it has been still for `interval`. A rejection is logged, not thrown. */
  onSave: (data: TData) => TValueOrPromise<TReturn | void>;
  /** @default 2 seconds */
  interval?: IDuration;
  /** Save the latest `data` on unmount. */
  enableSaveOnUnmount?: boolean;
  /** @default true */
  enabled?: boolean;
}

const logger = LoggerFactory.getLogger(['useAutosave']);

const DEFAULT_INTERVAL: IDuration = { value: 2, unit: DurationUnits.SECOND };

/** Runs `onSave` inside the promise, so a throw at once rejects like an async failure. */
const runSave = async <TData>(opts: {
  onSave: (data: TData) => unknown;
  value: TData;
}): Promise<void> => {
  await opts.onSave(opts.value);
};

/**
 * Calls `onSave` with `data` after it has stopped changing for `interval`. It saves only data that
 * differs from the last data it saved (the first `data` counts as saved), so neither the first render
 * nor a StrictMode remount saves. Nothing is saved while `enabled` is false. With `enableSaveOnUnmount`
 * the unmount saves data not saved yet. The latest `onSave` is always the one called.
 */
export const useAutosave = <TData, TReturn>(opts: IUseAutosaveOptions<TData, TReturn>) => {
  const { data, onSave, enableSaveOnUnmount, enabled = true } = opts;
  const interval = opts.interval ?? DEFAULT_INTERVAL;

  readDuration({ name: 'useAutosave interval', duration: interval, fallback: 0 });

  const valueOnCleanup = React.useRef(data);
  const lastSaved = React.useRef(data);
  const handleSave = React.useRef(onSave);
  const saveOnUnmount = React.useRef(enableSaveOnUnmount === true && enabled);

  const { debouncedValue: debouncedValueToSave } = useDebounce({
    value: data,
    delay: interval,
    enabled,
  });

  // The refs are refreshed before the save effect, so a save in the same render uses the new `onSave`.
  React.useEffect(() => {
    valueOnCleanup.current = data;
    handleSave.current = onSave;
    saveOnUnmount.current = enableSaveOnUnmount === true && enabled;

    return () => {};
  }, [data, onSave, enableSaveOnUnmount, enabled]);

  React.useEffect(() => {
    if (!enabled || Object.is(debouncedValueToSave, lastSaved.current)) {
      return () => {};
    }

    const previous = lastSaved.current;

    lastSaved.current = debouncedValueToSave;
    runSave({ onSave: handleSave.current, value: debouncedValueToSave }).catch((error: unknown) => {
      if (Object.is(lastSaved.current, debouncedValueToSave)) {
        lastSaved.current = previous;
      }

      logger.error('[useAutosave] Failed to save debounced value | error: %s', error);
    });

    return () => {};
  }, [debouncedValueToSave, enabled]);

  React.useEffect(() => {
    return () => {
      if (!saveOnUnmount.current || Object.is(valueOnCleanup.current, lastSaved.current)) {
        return;
      }

      runSave({ onSave: handleSave.current, value: valueOnCleanup.current }).catch(
        (error: unknown) => {
          logger.error('[useAutosave] Failed to save value on unmount | error: %s', error);
        },
      );
    };
  }, []);
};
