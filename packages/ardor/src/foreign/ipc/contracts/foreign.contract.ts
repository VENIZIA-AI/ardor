import { ForeignEvents } from '../common/constants/index.ts';
import { IPCContract } from './contract.ts';
import { ForeignEventData } from './foreign.event.ts';
import type { IIPCSchema } from './schema.ts';

const schemaOf = <T>(opts: { check: (value: unknown) => T | undefined }): IIPCSchema<T> => {
  return {
    '~standard': {
      version: 1,
      vendor: 'ardor',
      validate: (value) => {
        const checked = opts.check(value);

        return checked === undefined
          ? { issues: [{ message: 'does not match the foreign contract' }] }
          : { value: checked };
      },
    },
  };
};

const pathSchema = schemaOf<{ path: string }>({
  check: (value) => {
    const path = ForeignEventData.path({ data: value });

    return path === undefined ? undefined : { path };
  },
});

const resizeSchema = schemaOf<{ height: number }>({
  check: (value) => {
    const height = ForeignEventData.height({ data: value });

    return height === undefined ? undefined : { height };
  },
});

const errorSchema = schemaOf<{ message: string }>({
  check: (value) => {
    const message = ForeignEventData.message({ data: value });

    return message === undefined ? undefined : { message };
  },
});

const readySchema = schemaOf<Record<string, never>>({
  check: () => {
    return {};
  },
});

/** An event of ARDOR's own: its fixed name and the schema of its data. */
interface IForeignEvent<TName extends string, TData> {
  readonly event: TName;
  readonly schema: IIPCSchema<TData, TData>;
}

/** The shape of `ForeignContract`, written out so `tsc` 6 and 7 emit the same `.d.ts`. */
export interface IForeignContract {
  readonly version: '1';
  readonly commands: {};
  readonly events: {
    readonly ROUTE: IForeignEvent<typeof ForeignEvents.ROUTE, { path: string }>;
    readonly NAVIGATE: IForeignEvent<typeof ForeignEvents.NAVIGATE, { path: string }>;
    readonly RESIZE: IForeignEvent<typeof ForeignEvents.RESIZE, { height: number }>;
    readonly ERROR: IForeignEvent<typeof ForeignEvents.ERROR, { message: string }>;
    readonly READY: IForeignEvent<typeof ForeignEvents.READY, Record<string, never>>;
  };
}

/** The events of ARDOR's own between a host and a framed app; an app's own events go in its own contract. */
export const ForeignContract: IForeignContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {},
    events: {
      ROUTE: { event: ForeignEvents.ROUTE, schema: pathSchema },
      NAVIGATE: { event: ForeignEvents.NAVIGATE, schema: pathSchema },
      RESIZE: { event: ForeignEvents.RESIZE, schema: resizeSchema },
      ERROR: { event: ForeignEvents.ERROR, schema: errorSchema },
      READY: { event: ForeignEvents.READY, schema: readySchema },
    },
  },
});
