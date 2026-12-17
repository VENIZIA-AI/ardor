import { expect } from 'bun:test';

import type { IIPCSchema } from '../../ipc';

/** A Standard Schema made by hand: `check` decides, `path` is where a failure points. */
export const schemaOf = <T>(opts: {
  check: (value: unknown) => value is T;
  path?: string[];
}): IIPCSchema<T> => {
  const { check, path } = opts;

  return {
    '~standard': {
      version: 1,
      vendor: 'ardor-test',
      validate: (value: unknown) => {
        if (check(value)) {
          return { value };
        }

        return { issues: [{ message: 'does not match', path }] };
      },
    },
  };
};

/** Lets every queued microtask and the carriers' deliveries run. */
export const flush = (): Promise<void> => {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

/** Answers what `task` rejects with, or `undefined` when it resolves. */
export const rejectionOf = (opts: { task: Promise<unknown> }): Promise<unknown> => {
  return opts.task.then(
    () => {
      return undefined;
    },
    (error: unknown) => {
      return error;
    },
  );
};

/** Asserts that `task` rejects with an IPC error of this status and code. */
export const expectIPCError = async (opts: {
  task: Promise<unknown>;
  statusCode: number;
  code: string;
}): Promise<void> => {
  const { task, statusCode, code } = opts;

  const error = await rejectionOf({ task });

  expect(error).toMatchObject({ statusCode, normalized: { code } });
};
