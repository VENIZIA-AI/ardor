import { HTTP } from '@venizia/ignis-helpers/common';
import { ApplicationError, getError, MessageTemplate } from '@venizia/ignis-inversion';

/** A 502 raised where the response is read, with a text of its own in ARDOR's catalogues. */
const SCHEMA_MISMATCH_CODE = 'core.fetch.schema_mismatch';

/** What the user is told about a failed request. A 5xx hides what failed. */
export class ServerErrorUtility {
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
   * same instance, its `message` filled from its arguments. Anything else comes back as it is.
   */
  static toDisplayed(opts: { error: unknown }): unknown {
    const { error } = opts;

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

    if (!ServerErrorUtility.isHidden({ error })) {
      return error;
    }

    return getError({
      statusCode: error.statusCode,
      message: ServerErrorUtility.MESSAGE_KEY,
      messageCode: error.normalized.code,
      messageArgs: error.normalized.args,
      extra: error.extra,
      cause: error,
    });
  }
}
