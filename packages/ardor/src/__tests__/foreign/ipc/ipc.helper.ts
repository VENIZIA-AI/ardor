import { type ILogger, LogLevels, type TLogLevel } from '@venizia/ignis-helpers/core';
import { expect } from 'bun:test';
import {
  AbstractIPCTransport,
  type IIPCSchema,
  type TIPCMessage,
} from '../../../foreign/ipc/index.ts';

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

/** Lets every queued microtask and the transports' deliveries run. */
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

/** A transport a test drives by hand: `push` delivers at once, `send` only records. */
export class TestIPCTransport extends AbstractIPCTransport {
  readonly sent: TIPCMessage[] = [];
  readonly transfers: Array<Transferable[] | undefined> = [];

  send(opts: { message: TIPCMessage; transfer?: Transferable[] }): void {
    this.sent.push(opts.message);
    this.transfers.push(opts.transfer);
  }

  push(opts: { message: TIPCMessage }): void {
    this.deliver(opts);
  }
}

/** One line a `RecordingLogger` received. */
export interface ILoggedLine {
  level: TLogLevel;
  message: string;
  args: unknown[];
}

/** A logger that keeps every line, for `LoggerFactory.use({ provider: { get: () => logger } })`. */
export class RecordingLogger implements ILogger {
  readonly lines: ILoggedLine[] = [];

  debug(message: string, ...args: unknown[]): void {
    this.log(LogLevels.DEBUG, message, ...args);
  }

  info(message: string, ...args: unknown[]): void {
    this.log(LogLevels.INFO, message, ...args);
  }

  warn(message: string, ...args: unknown[]): void {
    this.log(LogLevels.WARN, message, ...args);
  }

  error(message: string, ...args: unknown[]): void {
    this.log(LogLevels.ERROR, message, ...args);
  }

  emerg(message: string, ...args: unknown[]): void {
    this.log(LogLevels.EMERG, message, ...args);
  }

  log(level: TLogLevel, message: string, ...args: unknown[]): void {
    this.lines.push({ level, message, args });
  }

  for(): ILogger {
    return this;
  }
}
