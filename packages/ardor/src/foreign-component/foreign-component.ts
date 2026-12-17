import { BaseComponent, CoreBindings } from '@venizia/ardor-kernel';
import { useApplicationContainer, useComponent } from '@venizia/ardor-react';
import { ConstClass, HTTP } from '@venizia/ignis-helpers/common';
import { BindingKeys, type Container, getError, inject } from '@venizia/ignis-inversion';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { ForeignHostProvider } from '../host/foreign-host';
import type {
  IForeignFallback,
  IForeignIdentity,
  IForeignRemotesLike,
} from '../host/foreign-host-types';
import { IPCBindingKeys } from '../ipc-controllers/ipc-bindings';
import { ForeignErrorCodes } from '../wire';

/**
 * Options of `ForeignComponent`: what every outlet of the shell shares. `remotes` is the loader, a
 * `ForeignRemotes` built from `@venizia/ardor/host`; the channel server is the one `IPCComponent` binds.
 */
export interface IForeignComponentOptions {
  remotes: IForeignRemotesLike;
  identity?: IForeignIdentity;
  fallback?: IForeignFallback;
  onError?(opts: { remote: string; error: unknown }): void;
}

/** The container keys of `ForeignComponent`. */
export class ForeignComponentBindings extends ConstClass {
  /** The options, read when none were handed over at registration. */
  static readonly OPTIONS = BindingKeys.build<IForeignComponentOptions>({
    key: '@app/foreign/options',
  });
}

/**
 * Holds what an ARDOR shell's outlets need, so its React code passes no props: register it with
 * `this.component(ForeignComponent, { options })` and put `ForeignShellProvider` around the outlets.
 */
export class ForeignComponent extends BaseComponent<IForeignComponentOptions> {
  private readonly application: Container;
  private resolved: IForeignComponentOptions | undefined;

  constructor(@inject({ key: CoreBindings.APPLICATION_INSTANCE }) application: Container) {
    super({ scope: ForeignComponent.name });
    this.application = application;
  }

  override binding(): void {
    this.resolved =
      this.options ??
      this.application.get({ key: ForeignComponentBindings.OPTIONS, isOptional: true });
  }

  /** The options in force; throws `500` when the component got none, at registration or under its key. */
  get host(): IForeignComponentOptions {
    if (!this.resolved) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.COMPONENT_UNCONFIGURED,
        message:
          '[ForeignComponent] no options | pass { options } to component() or bind ForeignComponentBindings.OPTIONS',
      });
    }

    return this.resolved;
  }
}

/** Props of `ForeignShellProvider`; each one that is not `undefined` beats what the application holds. */
export interface IForeignShellProviderProps extends Partial<IForeignComponentOptions> {
  children?: ReactNode;
}

/**
 * `ForeignHostProvider` filled from the ARDOR application: the options of `ForeignComponent` and, when
 * `IPCComponent` is registered, its channel server. Render it inside the application's context.
 */
export const ForeignShellProvider = (props: IForeignShellProviderProps): ReactElement => {
  const container = useApplicationContainer();
  const foreign = useComponent({ target: ForeignComponent });
  const ipc = container.get({ key: IPCBindingKeys.SERVER, isOptional: true });
  const { host } = foreign;

  return createElement(
    ForeignHostProvider,
    {
      remotes: props.remotes ?? host.remotes,
      ipc,
      identity: props.identity ?? host.identity,
      fallback: props.fallback ?? host.fallback,
      onError: props.onError ?? host.onError,
    },
    props.children,
  );
};
