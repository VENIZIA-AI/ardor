import { createContext, createElement, useContext, useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { ConstClass, HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import type {
  IIPCChannel,
  TIPCCommandNames,
  TIPCEventNames,
  TIPCInvokeOptions,
} from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import { type IIPCChannelHandle, IPCChannelHandle } from '../../ipc/handle/index.ts';

export type { TIPCCommandNames, TIPCEventNames, TIPCInvokeOptions };

/** The `messageCode` of an error the IPC hooks raise. */
export class IPCHookErrorCodes extends ConstClass {
  static readonly PROVIDER_MISSING = 'ipc.provider_missing';
}

/** Props of `IPCChannelProvider`. */
export interface IIPCChannelProviderProps {
  /** The channel the host gave the remote's `render` (`ipc`); absent when the host opened none. */
  channel?: IIPCChannel;
  children?: ReactNode;
}

interface IChannelContextValue {
  channel: IIPCChannel | undefined;
}

const IPCChannelContext = createContext<IChannelContextValue | undefined>(undefined);

/** Holds the remote's channel to the host for every hook `IPCChannelHook.create` makes. */
export const IPCChannelProvider = (props: IIPCChannelProviderProps): ReactElement => {
  const { channel, children } = props;

  const value = useMemo((): IChannelContextValue => {
    return { channel };
  }, [channel]);

  return createElement(IPCChannelContext.Provider, { value }, children);
};

/** Makes the React hook of a remote's channel to the host. */
export class IPCChannelHook {
  /**
   * `useInventoryToShellChannel = IPCChannelHook.create<{ source: InventoryContract; target: ShellContract }>()`.
   * The hook answers the typed handle of the channel `IPCChannelProvider` holds; it throws only outside that
   * provider.
   */
  static create<
    P extends { source: IIPCContract; target: IIPCContract },
  >(): () => IIPCChannelHandle<P['source'], P['target']> {
    const useChannel = (): IIPCChannelHandle<P['source'], P['target']> => {
      const value = useContext(IPCChannelContext);
      const channel = value?.channel;

      const handle = useMemo((): IIPCChannelHandle<P['source'], P['target']> => {
        return new IPCChannelHandle<P['source'], P['target']>({ channel });
      }, [channel]);

      if (!value) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          messageCode: IPCHookErrorCodes.PROVIDER_MISSING,
          message:
            '[IPCChannelHook] the channel hook runs outside IPCChannelProvider | wrap the tree in IPCChannelProvider',
        });
      }

      return handle;
    };

    return useChannel;
  }
}
