import React from 'react';

import { HTTP } from '@venizia/ignis-helpers/common';
import type { ApplicationError } from '@venizia/ignis-inversion';
import type { NotificationOptions, NotificationType } from 'ra-core';
import { useNotify, useTranslate } from 'ra-core';

import { ServerErrorUtility } from '@/utilities/server-error';

/**
 * Returns a function that shows an error notification for an `ApplicationError`: the message is its
 * normalized `code`, with its normalized `args` as message arguments. For a 5xx that holds only when
 * the catalogue has a complete sentence for the code: every `%{token}` filled, a plural form picked,
 * no object or `null` among the arguments, and no argument named `_` from the server. Any other 5xx
 * shows `ra.notification.http_error` with no arguments; the server's own text is never shown. A
 * response schema mismatch keeps its code. `options` override the type and the arguments. With no
 * code that is a text, a status of 500 or higher and an `Error` (an `abort(new Error(...))` reason
 * included) show `ra.notification.http_error`; an `AbortError` below 500 and anything else show
 * nothing. The function changes with the i18n provider object: build the provider once, outside
 * the render.
 */
export const useNotifyError = () => {
  const notify = useNotify();
  const translate = useTranslate();

  return React.useCallback(
    (
      error: ApplicationError,
      options?: NotificationOptions & {
        type?: NotificationType;
      },
    ) => {
      const code = error?.normalized?.code;

      if (typeof code !== 'string' || !code) {
        const failure: unknown = error;

        if (
          error?.statusCode >= HTTP.ResultCodes.RS_5.InternalServerError ||
          (failure instanceof Error && failure.name !== 'AbortError')
        ) {
          notify(ServerErrorUtility.MESSAGE_KEY, { type: 'error', ...options });
        }

        return;
      }

      // What fills the sentence on screen: `options` win over the error's own arguments.
      const { messageArgs } = { messageArgs: error.normalized.args, ...options };
      // `null` counts too. An `_` of the server is a text react-admin would show for a missing key.
      const isRefused =
        Object.values(messageArgs ?? {}).some((value) => typeof value === 'object') ||
        error.normalized.args?.['_'] !== undefined;
      let isGeneric = ServerErrorUtility.isHidden({ error });

      if (isGeneric && !isRefused) {
        // `_` is polyglot's default: a missing key answers it, with no missing-translation warning. A
        // provider that ignores it answers the key.
        const text = translate(code, { ...messageArgs, _: '' });

        // Incomplete: no sentence, an unfilled `%{token}`, or no plural form picked.
        isGeneric = text === '' || text === code || /%\{|\|{4}/.test(text);
      }

      notify(isGeneric ? ServerErrorUtility.MESSAGE_KEY : code, {
        type: 'error',
        messageArgs: isGeneric ? undefined : error.normalized.args,
        ...options,
      });
    },
    [notify, translate],
  );
};
