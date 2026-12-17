/** What a Module Federation bridge provider's `render` receives. `dom` and `basename` are the bridge's own names. */
export interface IForeignRenderOptions {
  dom: HTMLElement;
  moduleName?: string;
  basename?: string;
  memoryRoute?: { entryPath: string; initialState?: Record<string, unknown> };
  [key: string]: unknown;
}

/** What the host passes to `destroy`. */
export interface IForeignDestroyOptions {
  dom: HTMLElement;
  moduleName?: string;
}

/** The wire of the ecosystem: what every remote exposes, built with the bridge or not. */
export interface IForeignProvider {
  render(opts: IForeignRenderOptions): Promise<void> | void;
  destroy(opts: IForeignDestroyOptions): Promise<void> | void;
}

/** What a remote exports: a function that makes the provider. */
export type TForeignProvider = () => IForeignProvider;

/** ARDOR's own names for the same fields. */
export interface IForeignMountOptions {
  container: HTMLElement;
  basePath: string;
  moduleName?: string;
  props?: Record<string, unknown>;
}

/** What a remote application does for the host: mount into a container, and unmount. */
export interface IForeignApplication {
  mount(opts: IForeignMountOptions): Promise<void>;
  unmount(): Promise<void>;
}

/** The one place where ARDOR's `container` and `basePath` become the wire's `dom` and `basename`, and back. */
export class ForeignWire {
  static toRender(opts: IForeignMountOptions): IForeignRenderOptions {
    return {
      ...opts.props,
      dom: opts.container,
      moduleName: opts.moduleName,
      basename: opts.basePath,
    };
  }

  static toMount(opts: IForeignRenderOptions): IForeignMountOptions {
    const { dom, moduleName, basename, memoryRoute, ...props } = opts;

    return {
      container: dom,
      moduleName,
      basePath: basename ?? '/',
      props: memoryRoute ? { ...props, memoryRoute } : props,
    };
  }

  /** A remote wraps its application into the wire; the host only ever sees this shape. */
  static provider(opts: { create: () => IForeignApplication }): TForeignProvider {
    return () => {
      const application = opts.create();

      return {
        render: (render) => {
          return application.mount(ForeignWire.toMount(render));
        },
        destroy: () => {
          return application.unmount();
        },
      };
    };
  }
}
