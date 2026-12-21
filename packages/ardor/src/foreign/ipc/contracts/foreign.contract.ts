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

/**
 * The events of ARDOR's own between a host and a framed app; an app's own events go in its own contract.
 * The type is inline because a consumer's declaration file must be able to write it.
 */
export const ForeignContract: {
  readonly version: '1';
  readonly description: string;
  readonly commands: {};
  readonly events: {
    readonly ROUTE: {
      readonly event: typeof ForeignEvents.ROUTE;
      readonly description: string;
      readonly schema: IIPCSchema<{ path: string }, { path: string }>;
    };
    readonly NAVIGATE: {
      readonly event: typeof ForeignEvents.NAVIGATE;
      readonly description: string;
      readonly schema: IIPCSchema<{ path: string }, { path: string }>;
    };
    readonly RESIZE: {
      readonly event: typeof ForeignEvents.RESIZE;
      readonly description: string;
      readonly schema: IIPCSchema<{ height: number }, { height: number }>;
    };
    readonly ERROR: {
      readonly event: typeof ForeignEvents.ERROR;
      readonly description: string;
      readonly schema: IIPCSchema<{ message: string }, { message: string }>;
    };
    readonly READY: {
      readonly event: typeof ForeignEvents.READY;
      readonly description: string;
      readonly schema: IIPCSchema<Record<string, never>, Record<string, never>>;
    };
  };
} = IPCContract.define({
  contract: {
    version: '1',
    description: "ARDOR's own events between a host and a framed app.",
    commands: {},
    events: {
      ROUTE: {
        event: ForeignEvents.ROUTE,
        description: 'The framed app moved to another path; carries the new path.',
        schema: pathSchema,
      },
      NAVIGATE: {
        event: ForeignEvents.NAVIGATE,
        description: 'The host asks the framed app to go to a path.',
        schema: pathSchema,
      },
      RESIZE: {
        event: ForeignEvents.RESIZE,
        description: 'The framed app tells the host its content height.',
        schema: resizeSchema,
      },
      ERROR: {
        event: ForeignEvents.ERROR,
        description: 'The framed app failed to start or crashed; carries a message.',
        schema: errorSchema,
      },
      READY: {
        event: ForeignEvents.READY,
        description: 'The framed app finished starting and can be shown.',
        schema: readySchema,
      },
    },
  },
});
