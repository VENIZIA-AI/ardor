import { BaseComponent, CoreBindings } from '@venizia/ardor-kernel';
import { useApplicationContainer } from '@venizia/ardor-react';
import { ConstClass, HTTP } from '@venizia/ignis-helpers/common';
import {
  BindingKeys,
  type Container,
  getError,
  type IContainer,
  inject,
} from '@venizia/ignis-inversion';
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
  private readonly application: IContainer;
  private resolved: IForeignComponentOptions | undefined;

  constructor(@inject({ key: CoreBindings.APPLICATION_INSTANCE }) application: IContainer) {
    super({ scope: ForeignComponent.name });
    this.application = application;
  }

  override binding(): void {
    this.resolved =
      this.options ??
      this.application.get({ key: ForeignComponentBindings.OPTIONS, isOptional: true });
  }

  /**
   * Whether the component got options, at registration or under its key. Reads `false` until `binding()` has
   * run, whatever options were handed over.
   */
  get hasOptions(): boolean {
    return this.resolved !== undefined;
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

const findComponent = (opts: { container: Container }): ForeignComponent | undefined => {
  const { container } = opts;
  const key = container.getMetadataRegistry().getBindingKey({ target: ForeignComponent });

  if (!key || !container.isBound({ key })) {
    return undefined;
  }

  const instance = container.get({ key });

  if (!(instance instanceof ForeignComponent)) {
    return undefined;
  }

  return instance;
};

const resolveOptions = (opts: {
  container: Container;
  props: IForeignShellProviderProps;
}): IForeignComponentOptions => {
  const { container, props } = opts;
  const { remotes, identity, fallback, onError } = props;
  const isComplete = [remotes, identity, fallback, onError].every((value) => {
    return value !== undefined;
  });
  const foreign = isComplete ? undefined : findComponent({ container });

  if (foreign && (foreign.hasOptions || !remotes)) {
    const { host } = foreign;

    return {
      remotes: remotes ?? host.remotes,
      identity: identity ?? host.identity,
      fallback: fallback ?? host.fallback,
      onError: onError ?? host.onError,
    };
  }

  if (!remotes) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      messageCode: ForeignErrorCodes.COMPONENT_UNCONFIGURED,
      message:
        '[ForeignShellProvider] no remotes prop and no ForeignComponent | pass remotes or register ForeignComponent with { options }',
    });
  }

  return { remotes, identity, fallback, onError };
};

/**
 * `ForeignHostProvider` filled from the ARDOR application: `ForeignComponent`'s options for each prop that is
 * `undefined` and, when `IPCComponent` is registered, its channel server. With `remotes` given it works
 * without `ForeignComponent`. Render it inside the application's context.
 */
export const ForeignShellProvider = (props: IForeignShellProviderProps): ReactElement => {
  const container = useApplicationContainer();
  const ipc = container.get({ key: IPCBindingKeys.SERVER, isOptional: true });
  const options = resolveOptions({ container, props });

  return createElement(ForeignHostProvider, { ...options, ipc }, props.children);
};
