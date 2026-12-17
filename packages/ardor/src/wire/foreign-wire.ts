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

/** Reads the wire's `dom` and `basename` as ARDOR's `container` and `basePath`. */
export class ForeignWire {
  static toMount(opts: IForeignRenderOptions): IForeignMountOptions {
    const { dom, moduleName, basename, memoryRoute, ...props } = opts;

    return {
      container: dom,
      moduleName,
      basePath: basename ?? '/',
      props: memoryRoute ? { ...props, memoryRoute } : props,
    };
  }
}
