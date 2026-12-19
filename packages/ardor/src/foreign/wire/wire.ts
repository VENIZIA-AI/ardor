import { DurationMultipliers, HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { IPCTimeouts } from '../ipc/common/constants/index.ts';
import { ForeignErrorCodes } from './common/constants/index.ts';
import type { IForeignMountOptions, IForeignRenderOptions } from './common/types.ts';

/** How long a framed page has to connect, read from the option or the default. */
export class ForeignConnectTimeout {
  /** Answers milliseconds; throws when the option is zero, negative or not a duration. */
  static read(opts: { name: string; value: IDuration | undefined }): number {
    const { name, value } = opts;

    if (value === undefined) {
      return IPCTimeouts.CONNECT_MS;
    }

    const milliseconds = DurationMultipliers.toMilliseconds(value);

    if (milliseconds === null || milliseconds <= 0) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message: `[ForeignFrame] the connect timeout of "${name}" must be longer than zero | give a duration such as { value: 30, unit: DurationUnits.SECOND }`,
      });
    }

    return milliseconds;
  }
}

/** Reads the wire's `dom` and `basename` as ARDOR's `container` and `basePath`. */
export class ForeignWire {
  static toMount(opts: IForeignRenderOptions): IForeignMountOptions {
    const { dom, moduleName, basename, memoryRoute, ipc, ...props } = opts;

    return {
      container: dom,
      moduleName,
      ipc,
      basePath: basename ?? '/',
      props: memoryRoute ? { ...props, memoryRoute } : props,
    };
  }
}
