import { HTTP } from '@venizia/ignis-helpers/common';
import type { ApplicationError } from '@venizia/ignis-inversion';

import { ServerErrorUtility } from '@/utilities/server-error';

/** The `translate` that `ErrorText.resolve` calls: a key and options in, the text out. */
export type TErrorTextTranslate = (key: string, options?: Record<string, unknown>) => string;

/**
 * What an error shows: `text` is the code, for the catalogue to translate with `args`; `generic` is
 * the fixed server-error text, with no arguments; `none` shows nothing.
 */
export type TErrorText =
  | { type: 'text'; key: string; args: Record<string, unknown> | undefined }
  | { type: 'generic'; key: typeof ServerErrorUtility.MESSAGE_KEY }
  | { type: 'none' };

const GENERIC: TErrorText = Object.freeze({ type: 'generic', key: ServerErrorUtility.MESSAGE_KEY });

/** The rule `useNotifyError` follows, as a function of its inputs. */
export class ErrorText {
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

      return isFailed ? GENERIC : { type: 'none' };
    }

    const args = Object.hasOwn(opts, 'messageArgs') ? opts.messageArgs : error.normalized.args;
    // `null` counts too. An `_` of the server is a text react-admin would show for a missing key.
    const isRefused =
      Object.values(args ?? {}).some((value) => typeof value === 'object') ||
      error.normalized.args?.['_'] !== undefined;
    let isGeneric = ServerErrorUtility.isHidden({ error });

    if (isGeneric && !isRefused) {
      // `_` is polyglot's default: a missing key answers it, with no missing-translation warning. A
      // provider that ignores it answers the key.
      const text = translate(code, { ...args, _: '' });

      // Incomplete: no sentence, an unfilled `%{token}`, or no plural form picked.
      isGeneric = text === '' || text === code || /%\{|\|{4}/.test(text);
    }

    return isGeneric ? GENERIC : { type: 'text', key: code, args };
  }
}
