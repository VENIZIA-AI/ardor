import { createElement, type ReactElement, type ReactNode } from 'react';

import { BaseComponent } from '@venizia/ardor-kernel';
import { useApplicationContainer } from '@venizia/ardor-react';
import { HTTP, type IDuration, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IHTTPRetryOptions } from '@venizia/ignis-helpers/core';
import { type Container, getError } from '@venizia/ignis-inversion';
import { IPCBindingKeys } from '../controller/common/keys.ts';
import { preferDefined } from '../host/common/prefer-defined.ts';
import type { IForeignFallback, IForeignIdentity } from '../host/common/types.ts';
import { ForeignHostContextProvider } from '../host/contexts/host.context.tsx';
import { ForeignRemotes } from '../host/remotes/remotes.ts';
import { ForeignDurations } from '../wire/durations.ts';
import { ForeignErrorCodes, type IForeignRemote, type TForeignHeartbeat } from '../wire/index.ts';

/** Options of `ForeignComponent`: the remotes of the host, and what every outlet of the shell shares. */
export interface IForeignComponentOptions {
  /** Returns the remote list, or a promise of it; read once and kept. */
  remotes: () => TValueOrPromise<IForeignRemote[]>;
  /** Tries a failed load again. The `remotes` function is never retried. */
  retry?: IHTTPRetryOptions;
  identity?: IForeignIdentity;
  fallback?: IForeignFallback;
  /** How long a remote has to answer the leave check; the remote's own entry beats it, a call's own beats both. @default 3 seconds */
  leaveTimeout?: IDuration;
  /** Notices a framed remote that stopped answering, for every frame of the app: `{ use: true, interval?, timeout? }`, 30 seconds and three intervals. A remote's own `heartbeat` beats it. @default `{ use: false }` */
  heartbeat?: TForeignHeartbeat;
  onError?(opts: { remote: string; error: unknown }): void;
}

/** The loader and the shared options of the outlets. */
interface IForeignHostOptions {
  remotes: ForeignRemotes;
  identity?: IForeignIdentity;
  fallback?: IForeignFallback;
  leaveTimeout?: IDuration;
  heartbeat?: TForeignHeartbeat;
  onError?(opts: { remote: string; error: unknown }): void;
}

/**
 * Holds what an ARDOR shell's outlets need, so its React code passes no props: register it with
 * `this.component(ForeignComponent, { options })` and put `ForeignHostProvider` around the outlets. The
 * channel server is the one `IPCComponent` binds.
 */
export class ForeignComponent extends BaseComponent<IForeignComponentOptions> {
  private resolved: IForeignHostOptions | undefined;

  constructor() {
    super({ scope: ForeignComponent.name });
  }

  override binding(): void {
    const { options } = this;

    if (!options) {
      return;
    }

    if (options.leaveTimeout) {
      ForeignDurations.check({
        name: 'ForeignComponent',
        option: 'the leave timeout',
        value: options.leaveTimeout,
      });
    }

    ForeignDurations.heartbeat({ name: 'ForeignComponent', heartbeat: options.heartbeat });

    this.resolved = {
      remotes: new ForeignRemotes({
        remotes: options.remotes,
        retry: options.retry,
      }),
      identity: options.identity,
      fallback: options.fallback,
      leaveTimeout: options.leaveTimeout,
      heartbeat: options.heartbeat,
      onError: options.onError,
    };
  }

  /** The loader and the options in force; throws `500` when the component got no options at registration. */
  get host(): IForeignHostOptions {
    if (!this.resolved) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.COMPONENT_UNCONFIGURED,
        message: '[ForeignComponent] no options | pass { options } to component()',
      });
    }

    return this.resolved;
  }
}

/** Props of `ForeignHostProvider`; each one that is not `undefined` beats what `ForeignComponent` holds. */
export interface IForeignHostProviderProps {
  identity?: IForeignIdentity;
  fallback?: IForeignFallback;
  onError?(opts: { remote: string; error: unknown }): void;
  children?: ReactNode;
}

const findComponent = (opts: { container: Container }): ForeignComponent => {
  const { container } = opts;
  const key = container.getMetadataRegistry().getBindingKey({ target: ForeignComponent });
  const instance = key && container.isBound({ key }) ? container.get({ key }) : undefined;

  if (!(instance instanceof ForeignComponent)) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      messageCode: ForeignErrorCodes.COMPONENT_UNCONFIGURED,
      message:
        '[ForeignHostProvider] ForeignComponent is not registered | register it with component()',
    });
  }

  return instance;
};

/**
 * Gives the outlets below it what `ForeignComponent` holds and, when `IPCComponent` is registered, its channel
 * server. Render it inside the application's context.
 */
export const ForeignHostProvider = (props: IForeignHostProviderProps): ReactElement => {
  const container = useApplicationContainer();
  const ipc = container.get({ key: IPCBindingKeys.SERVER, isOptional: true });
  const { host } = findComponent({ container });

  return createElement(
    ForeignHostContextProvider,
    {
      remotes: host.remotes,
      ipc,
      identity: {
        tenantId: preferDefined({ over: props.identity?.tenantId, base: host.identity?.tenantId }),
        userId: preferDefined({ over: props.identity?.userId, base: host.identity?.userId }),
      },
      fallback: {
        loading: preferDefined({ over: props.fallback?.loading, base: host.fallback?.loading }),
        error: preferDefined({ over: props.fallback?.error, base: host.fallback?.error }),
      },
      leaveTimeout: host.leaveTimeout,
      heartbeat: host.heartbeat,
      onError: props.onError ?? host.onError,
    },
    props.children,
  );
};
