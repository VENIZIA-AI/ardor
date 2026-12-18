import React from 'react';

/** When `useBeforeUnload` asks. */
export interface IUseBeforeUnloadOptions {
  /** @default true */
  enabled?: boolean;
}

/**
 * While `enabled`, asks the browser to confirm before the page is left or reloaded.
 */
export const useBeforeUnload = (opts: IUseBeforeUnloadOptions) => {
  const { enabled = true } = opts;

  const handleBeforeUnload = React.useCallback(
    (event: BeforeUnloadEvent) => {
      if (!enabled) {
        return;
      }

      event.preventDefault();
    },
    [enabled],
  );

  React.useEffect(() => {
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [handleBeforeUnload]);
};
