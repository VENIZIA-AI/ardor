import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import type { ApplicationError } from '@venizia/ignis-inversion';
import { IPCErrorCodes } from './constants/index.ts';
import type { TIPCErrorCode } from './types.ts';

/** An error as an `ERROR` message carries it: serialisable, with nothing of the failing handler's own text. */
export interface IIPCWireError {
  statusCode: number;
  code: string;
  message: string;
}

/** Options of `IPCErrorFactory.create`. */
export interface IIPCErrorCreateOptions {
  code: TIPCErrorCode;
  /** Replaces the code's default text; never put a handler's text or a validated value here. */
  message?: string;
  cause?: unknown;
}

/** The IPC error table: the HTTP status and the default text of every `IPCErrorCodes` value. */
export class IPCErrorFactory {
  /** The nginx "client closed request" status; `HTTP.ResultCodes` has no constant for it. */
  static readonly CLIENT_CLOSED_REQUEST = 499;

  /** The HTTP status of each IPC error code. */
  static readonly STATUSES: Readonly<Record<TIPCErrorCode, number>> = {
    [IPCErrorCodes.CHANNEL_CLOSED]: HTTP.ResultCodes.RS_5.ServiceUnavailable,
    [IPCErrorCodes.COMMAND_UNKNOWN]: HTTP.ResultCodes.RS_5.NotImplemented,
    [IPCErrorCodes.COMMAND_FORBIDDEN]: HTTP.ResultCodes.RS_4.Forbidden,
    [IPCErrorCodes.HANDLER_FAILED]: HTTP.ResultCodes.RS_5.InternalServerError,
    [IPCErrorCodes.TIMEOUT]: HTTP.ResultCodes.RS_5.GatewayTimeout,
    [IPCErrorCodes.CANCELLED]: IPCErrorFactory.CLIENT_CLOSED_REQUEST,
    [IPCErrorCodes.INVALID]: HTTP.ResultCodes.RS_4.UnprocessableEntity,
    [IPCErrorCodes.RATE_LIMITED]: HTTP.ResultCodes.RS_4.TooManyRequests,
    [IPCErrorCodes.COMMAND_DUPLICATE]: HTTP.ResultCodes.RS_5.InternalServerError,
    [IPCErrorCodes.TUNNEL_NOT_FOUND]: HTTP.ResultCodes.RS_4.NotFound,
    [IPCErrorCodes.TUNNEL_AMBIGUOUS]: HTTP.ResultCodes.RS_4.Conflict,
  };

  /** The default text of each IPC error code; it never carries a handler's text or a validated value. */
  static readonly MESSAGES: Readonly<Record<TIPCErrorCode, string>> = {
    [IPCErrorCodes.CHANNEL_CLOSED]:
      '[IPC] the channel is closed | open a new channel to the remote',
    [IPCErrorCodes.COMMAND_UNKNOWN]:
      '[IPC] no handler serves this command | register a handler for it on the other side',
    [IPCErrorCodes.COMMAND_FORBIDDEN]:
      '[IPC] this remote is not granted the scope of this command | grant it with a grant provider',
    [IPCErrorCodes.HANDLER_FAILED]:
      '[IPC] the handler of this command failed | read the log of the side that serves it',
    [IPCErrorCodes.TIMEOUT]:
      '[IPC] the command got no answer in time | raise the timeout or answer sooner',
    [IPCErrorCodes.CANCELLED]: '[IPC] the call was cancelled by its signal',
    [IPCErrorCodes.INVALID]: '[IPC] a value does not match its schema',
    [IPCErrorCodes.RATE_LIMITED]:
      '[IPC] too many calls in one window | send fewer, or raise the limit on the side that serves them',
    [IPCErrorCodes.COMMAND_DUPLICATE]:
      '[IPC] a command is served twice | serve each command from one handler',
    [IPCErrorCodes.TUNNEL_NOT_FOUND]: '[IPC] the remote is not mounted or states no contract',
    [IPCErrorCodes.TUNNEL_AMBIGUOUS]: '[IPC] the remote is mounted more than once',
  };

  /** Builds the error of an IPC code, with its status and its code as `messageCode`. */
  static create(opts: IIPCErrorCreateOptions): ApplicationError {
    const { code, message, cause } = opts;

    return getError({
      statusCode: IPCErrorFactory.STATUSES[code],
      messageCode: code,
      message: message ?? IPCErrorFactory.MESSAGES[code],
      cause,
    });
  }

  /**
   * The wire form of a caught value. An error built by `IPCErrorFactory.create` keeps its code and text; anything
   * else becomes `500 ipc.handler_failed` with the fixed text, so a handler's own message never crosses.
   */
  static toWire(opts: { error: unknown }): IIPCWireError {
    const code = IPCErrorFactory.readCode({ error: opts.error });

    if (code === undefined || !(opts.error instanceof Error)) {
      return {
        statusCode: IPCErrorFactory.STATUSES[IPCErrorCodes.HANDLER_FAILED],
        code: IPCErrorCodes.HANDLER_FAILED,
        message: IPCErrorFactory.MESSAGES[IPCErrorCodes.HANDLER_FAILED],
      };
    }

    return { statusCode: IPCErrorFactory.STATUSES[code], code, message: opts.error.message };
  }

  /** Rebuilds the error of an `ERROR` message; a code that is not an IPC code reads as `ipc.handler_failed`. */
  static fromWire(opts: { error: unknown }): ApplicationError {
    const { error } = opts;
    const code: unknown =
      typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined;
    const message: unknown =
      typeof error === 'object' && error !== null ? Reflect.get(error, 'message') : undefined;

    if (!IPCErrorCodes.isValid(code) || code === IPCErrorCodes.HANDLER_FAILED) {
      return IPCErrorFactory.create({ code: IPCErrorCodes.HANDLER_FAILED });
    }

    return IPCErrorFactory.create({
      code,
      message: typeof message === 'string' ? message : undefined,
    });
  }

  /** `true` for an error built by `IPCErrorFactory.create`, the errors that cross the wire as they are. */
  static isIPCError(opts: { error: unknown }): boolean {
    return IPCErrorFactory.readCode(opts) !== undefined;
  }

  private static readCode(opts: { error: unknown }): TIPCErrorCode | undefined {
    const { error } = opts;

    if (typeof error !== 'object' || error === null) {
      return undefined;
    }

    const normalized: unknown = Reflect.get(error, 'normalized');
    const code: unknown =
      typeof normalized === 'object' && normalized !== null
        ? Reflect.get(normalized, 'code')
        : undefined;

    return IPCErrorCodes.isValid(code) ? code : undefined;
  }
}
