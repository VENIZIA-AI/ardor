import type { DefaultAuthService, IAuthProvider, IDataProvider } from '@venizia/ardor';
import { getError } from '@venizia/ignis-inversion';

/** What the host hands to a remote of the same build: the instances the host's application resolved. The host sets them after `start()`. */
export const hostInstances: {
  authService?: DefaultAuthService;
  dataProvider?: IDataProvider;
  authProvider?: IAuthProvider;
} = {};

/** `?quiet` in the address: the host guards no page and asks nothing from the API, so only the remote reacts to the end of a session. */
export const isQuietHost = (): boolean => {
  return new URLSearchParams(window.location.search).has('quiet');
};

/** What the host's auth provider counted: the starts and the clears of the session, each clear with its reason. */
export const sessionProbe: { started: number; cleared: Array<string> } = { started: 0, cleared: [] };

/** The host's instances, or a throw that says the host did not set them: a remote opened before the host started. */
export const requireHost = (): {
  authService: DefaultAuthService;
  dataProvider: IDataProvider;
  authProvider: IAuthProvider;
} => {
  const { authService, dataProvider, authProvider } = hostInstances;

  if (!authService || !dataProvider || !authProvider) {
    throw getError({ message: '[shared] The host has not set its instances yet | start the host first' });
  }

  return { authService, dataProvider, authProvider };
};
