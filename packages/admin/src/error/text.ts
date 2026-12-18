import { HTTP } from '@venizia/ignis-helpers/common';
import { ApplicationError, getError, MessageTemplate } from '@venizia/ignis-inversion';

/** A 502 raised where the response is read, with a text of its own in ARDOR's catalogues. */
const SCHEMA_MISMATCH_CODE = 'core.fetch.schema_mismatch';

/** The `translate` that `ErrorText.resolve` calls: a key and options in, the text out. */
export type TErrorTextTranslate = (key: string, options?: Record<string, unknown>) => string;

/**
 * What an error shows: `text` is the code, for the catalogue to translate with `args`; `generic` is
 * the fixed server-error text, with no arguments; `none` shows nothing.
 */
export type TErrorText =
  | { type: 'text'; key: string; args: Record<string, unknown> | undefined }
  | { type: 'generic'; key: typeof ErrorText.MESSAGE_KEY }
  | { type: 'none' };

/** The rule `useNotifyError` follows, as a function of its inputs, and what the user is told about a failed request. A 5xx hides what failed. */
export class ErrorText {
  static readonly MESSAGE_KEY = 'ra.notification.http_error';

  /** A status of 500 or higher, the response schema mismatch aside. */
  static isHidden(opts: { error: ApplicationError }): boolean {
    const { statusCode, normalized } = opts.error;

    return (
      statusCode >= HTTP.ResultCodes.RS_5.InternalServerError &&
      normalized?.code !== SCHEMA_MISMATCH_CODE
    );
  }

  /**
   * A hidden error again with `MESSAGE_KEY` as its message, which react-admin's own notifications
   * translate; the error itself is the `cause`. An `ApplicationError` below 500 comes back as the
   * same instance, its `message` filled from its arguments. A `TypeError`, which is what a request
   * that cannot reach the server rejects with, becomes a 500 with `MESSAGE_KEY` and the `TypeError`
   * as `cause`, unless `signal` aborted. Anything else comes back as it is.
   */
  static toDisplayed(opts: { error: unknown; signal?: AbortSignal }): unknown {
    const { error, signal } = opts;

    // `fetch` gives a network failure no type of its own: a programming `TypeError` looks the same.
    if (error instanceof TypeError && !signal?.aborted) {
      return getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: ErrorText.MESSAGE_KEY,
        cause: error,
      });
    }

    if (!ApplicationError.isApplicationError(error)) {
      return error;
    }

    if (error.statusCode < HTTP.ResultCodes.RS_5.InternalServerError) {
      const { text, args } = error.normalized;

      // A message changed after the error was made is kept, so only one still equal to its template
      // is filled. `Reflect.set` answers `false` for a frozen error where an assignment throws.
      if (error.message === text) {
        Reflect.set(error, 'message', MessageTemplate.render({ text, args }).text);
      }

      return error;
    }

    if (!ErrorText.isHidden({ error })) {
      return error;
    }

    return getError({
      statusCode: error.statusCode,
      message: ErrorText.MESSAGE_KEY,
      messageCode: error.normalized.code,
      messageArgs: error.normalized.args,
      extra: error.extra,
      cause: error,
    });
  }

  private static readonly GENERIC: TErrorText = Object.freeze({
    type: 'generic',
    key: ErrorText.MESSAGE_KEY,
  });

  /**
   * Which text an error notification shows. The message is the normalized `code` with its `args`.
   * For a 5xx that holds only when `translate` gives the code a complete sentence: every `%{token}`
   * filled, a plural form picked, no object or `null` among the arguments, and no argument named
   * `_` from the server. Any other 5xx is `generic`; the server's own text is never shown. A
   * response schema mismatch keeps its code, and a 4xx is always its code. `messageArgs` replaces
   * the arguments of the error when it is given, `undefined` too. With no code that is a text, a
   * status of 500 or higher and an `Error` (an `abort(new Error(...))` reason included) are
   * `generic`; an `AbortError` below 500 and anything else are `none`.
   */
  static resolve(opts: {
    error: ApplicationError;
    translate: TErrorTextTranslate;
    messageArgs?: Record<string, unknown>;
  }): TErrorText {
    const { error, translate } = opts;
    const code = error?.normalized?.code;

    if (typeof code !== 'string' || !code) {
      const failure: unknown = error;
      const isFailed =
        error?.statusCode >= HTTP.ResultCodes.RS_5.InternalServerError ||
        (failure instanceof Error && failure.name !== 'AbortError');

      return isFailed ? ErrorText.GENERIC : { type: 'none' };
    }

    const args = Object.hasOwn(opts, 'messageArgs') ? opts.messageArgs : error.normalized.args;
    // `null` counts too. An `_` of the server is a text react-admin would show for a missing key.
    const isRefused =
      Object.values(args ?? {}).some((value) => {
        return typeof value === 'object';
      }) || error.normalized.args?.['_'] !== undefined;
    let isGeneric = ErrorText.isHidden({ error });

    if (isGeneric && !isRefused) {
      // `_` is polyglot's default: a missing key answers it, with no missing-translation warning. A
      // provider that ignores it answers the key.
      const text = translate(code, { ...args, _: '' });

      // Incomplete: no sentence, an unfilled `%{token}`, or no plural form picked.
      isGeneric = text === '' || text === code || /%\{|\|{4}/.test(text);
    }

    return isGeneric ? ErrorText.GENERIC : { type: 'text', key: code, args };
  }
}
