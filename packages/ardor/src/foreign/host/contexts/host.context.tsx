import { createContext, useContext, useMemo } from 'react';
import type { ReactElement } from 'react';

import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes } from '../../wire/common/constants/index.ts';
import type {
  IForeignHostContextProviderProps,
  IForeignHostContextValue,
} from '../common/types.ts';

const NO_IDENTITY = {};

/** The context the outlets read; `ForeignHostProvider` fills it. */
const ForeignHostContext = createContext<IForeignHostContextValue | undefined>(undefined);

/** Answers the host's context; throws when no `ForeignHostProvider` is above. */
export const useForeignHost = (): IForeignHostContextValue => {
  const value = useContext(ForeignHostContext);

  if (!value) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      messageCode: ForeignErrorCodes.HOST_MISSING,
      message:
        '[useForeignHost] no ForeignHostProvider above | wrap the outlets in ForeignHostProvider',
    });
  }

  return value;
};

/** Gives the outlets below it the remote loader, the channel server, the identity and the fallback. */
export const ForeignHostContextProvider = (
  props: IForeignHostContextProviderProps,
): ReactElement => {
  const { remotes, ipc, identity, fallback, leaveTimeout, heartbeat, onError, children } = props;

  const value = useMemo((): IForeignHostContextValue => {
    return {
      remotes,
      ipc,
      identity: identity ?? NO_IDENTITY,
      fallback,
      leaveTimeout,
      heartbeat,
      onError,
    };
  }, [remotes, ipc, identity, fallback, leaveTimeout, heartbeat, onError]);

  return <ForeignHostContext.Provider value={value}>{children}</ForeignHostContext.Provider>;
};
