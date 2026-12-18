import React from 'react';

import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import type { TValueOrPromise } from '@venizia/ignis-inversion';
import { LoggerFactory } from '@venizia/ignis-helpers/core';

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

/**
 * Calls `onSave` with `data` after it has stopped changing for `interval`. The first
 * render does not save. The latest `onSave` is always the one called.
 */
export const useAutosave = <TData, TReturn>(opts: IUseAutosaveOptions<TData, TReturn>) => {
  const { data, onSave, interval = DEFAULT_INTERVAL, enableSaveOnUnmount, enabled = true } = opts;

  const valueOnCleanup = React.useRef(data);
  const initialRender = React.useRef(true);
  const handleSave = React.useRef(onSave);

  const { debouncedValue: debouncedValueToSave } = useDebounce({
    value: data,
    delay: interval,
    enabled,
  });

  React.useEffect(() => {
    if (initialRender.current) {
      initialRender.current = false;

      return () => {};
    }

    Promise.resolve(handleSave.current(debouncedValueToSave)).catch((error: unknown) => {
      logger.error('[useAutosave] Failed to save debounced value | error: %s', error);
    });

    return () => {};
  }, [debouncedValueToSave]);

  React.useEffect(() => {
    valueOnCleanup.current = data;

    return () => {};
  }, [data]);

  React.useEffect(() => {
    handleSave.current = onSave;

    return () => {};
  }, [onSave]);

  React.useEffect(() => {
    return () => {
      if (!enableSaveOnUnmount) {
        return;
      }

      Promise.resolve(handleSave.current(valueOnCleanup.current)).catch((error: unknown) => {
        logger.error('[useAutosave] Failed to save value on unmount | error: %s', error);
      });
    };
  }, [enableSaveOnUnmount]);
};
