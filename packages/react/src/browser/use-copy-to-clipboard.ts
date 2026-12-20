import React from 'react';

import { BrowserClipboard } from '@venizia/ardor-kernel';
import { DurationMultipliers, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';

const logger = LoggerFactory.getLogger(['useCopyToClipboard']);

/** How long `useCopyToClipboard` keeps `isCopied` set. */
export interface IUseCopyToClipboardOptions {
  /** Set `isCopied` back to `false` this long after a copy; none, or 0 or less, never resets. */
  reset?: IDuration;
  /** Removed: pass `reset: { value, unit }`. */
  resetMs?: never;
}

/** The copy function of `useCopyToClipboard` and the result of its last call. */
export interface IUseCopyToClipboardReturn {
  /** Resolves `true` when the text is on the clipboard and `false` otherwise, and never throws. */
  copy: (opts: { value: string }) => Promise<boolean>;
  /** The result of the last copy, until `reset` has passed. */
  isCopied: boolean;
}

// A hook is never handed an async function, so the copy lives outside it.
const copyToClipboard = async (opts: { value: string }): Promise<boolean> => {
  const isCopied = await BrowserClipboard.writeText({ text: opts.value });

  if (!isCopied) {
    logger.warn('[copy] The clipboard did not take the text');
  }

  return isCopied;
};

/**
 * Copies text with `BrowserClipboard`; `isCopied` is the result of the last copy.
 *
 * @example
 * ```tsx
 * import { DurationUnits } from '@venizia/ignis-helpers/common';
 * import { useCopyToClipboard } from '@venizia/ardor';
 *
 * export function CopyButton() {
 *   const { copy, isCopied } = useCopyToClipboard({ reset: { value: 2, unit: DurationUnits.SECOND } });
 *   return <button onClick={() => copy({ value: 'hello' })}>{isCopied ? 'Copied' : 'Copy'}</button>;
 * }
 * ```
 */
export const useCopyToClipboard = (
  opts: IUseCopyToClipboardOptions = {},
): IUseCopyToClipboardReturn => {
  const reset = opts.reset ?? null;
  const resetMs =
    reset === null
      ? 0
      : DurationMultipliers.requireMilliseconds({
          duration: reset,
          name: 'useCopyToClipboard reset',
        });
  const [isCopied, setCopied] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout>>(undefined);

  React.useEffect(() => {
    return () => {
      return clearTimeout(timerRef.current);
    };
  }, []);

  const copy = React.useCallback(
    (copyOpts: { value: string }) => {
      return copyToClipboard(copyOpts).then((isDone) => {
        clearTimeout(timerRef.current);
        setCopied(isDone);

        if (isDone && resetMs > 0) {
          timerRef.current = setTimeout(() => {
            return setCopied(false);
          }, resetMs);
        }

        return isDone;
      });
    },
    [resetMs],
  );

  return { copy, isCopied };
};
