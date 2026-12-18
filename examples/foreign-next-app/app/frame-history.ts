import { ForeignFrame } from '@venizia/ardor/remote';

/**
 * The Next App Router has no memory router: it always writes the address bar of its document with `pushState`. In a
 * frame that adds entries to the session history the host owns, so Back would step through the frame's own entries.
 * Inside a frame `pushState` replaces the current entry instead; the host writes the one entry per route.
 */
export const keepFrameHistoryInPlace = (): void => {
  if (typeof window === 'undefined' || !ForeignFrame.isFramed()) {
    return;
  }

  const { history } = window;
  const { replaceState } = history;

  history.pushState = (...args: Parameters<History['pushState']>): void => {
    replaceState.apply(history, args);
  };
};
