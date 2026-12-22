import type { IForeignMountOptions, IForeignRenderOptions } from './common/types.ts';

/** Reads the wire's `dom` and `basename` as ARDOR's `container` and `basePath`. */
export class ForeignWire {
  static toMount(opts: IForeignRenderOptions): IForeignMountOptions {
    const { dom, moduleName, basename, memoryRoute, ipc, hostNavigation, ...props } = opts;

    return {
      container: dom,
      moduleName,
      ipc,
      navigation: hostNavigation,
      basePath: basename ?? '/',
      props: memoryRoute ? { ...props, memoryRoute } : props,
    };
  }
}
