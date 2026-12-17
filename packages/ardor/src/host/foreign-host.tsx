import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { createContext, type ReactElement, useContext, useMemo } from 'react';
import { ForeignErrorCodes } from '../wire';
import type { IForeignHostContextValue, IForeignHostProviderProps } from './foreign-host-types';

const NO_IDENTITY = {};

/** The context the outlets read; use `ForeignHostProvider` to fill it. */
export const ForeignHostContext = createContext<IForeignHostContextValue | undefined>(undefined);

/** Answers the host's context; throws when no `ForeignHostProvider` is above. */
export const useForeignHost = (): IForeignHostContextValue => {
  const value = useContext(ForeignHostContext);

  if (!value) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      messageCode: ForeignErrorCodes.HOST_MISSING,
      message:
        '[useForeignHost] no ForeignHostProvider above | wrap the app in ForeignHostProvider',
    });
  }

  return value;
};

/** Gives the outlets below it the remote loader, the channel server, the identity and the fallback. */
export const ForeignHostProvider = (props: IForeignHostProviderProps): ReactElement => {
  const { remotes, ipc, identity, fallback, onError, children } = props;

  const value = useMemo((): IForeignHostContextValue => {
    return { remotes, ipc, identity: identity ?? NO_IDENTITY, fallback, onError };
  }, [remotes, ipc, identity, fallback, onError]);

  return <ForeignHostContext.Provider value={value}>{children}</ForeignHostContext.Provider>;
};

/** The host's entry for components: `ArdorHost.useForeignHost()`. */
export class ArdorHost {
  static readonly useForeignHost = useForeignHost;
}
