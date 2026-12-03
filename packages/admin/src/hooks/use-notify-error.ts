import React from 'react';

import type { ApplicationError } from '@venizia/ignis-inversion';
import type { NotificationOptions, NotificationType } from 'ra-core';
import { useNotify, useTranslate } from 'ra-core';

import { ErrorText } from '@/common/error-text';

/**
 * Returns a function that shows an error notification for an `ApplicationError`.
 *
 * The notification text comes from `ErrorText.resolve`:
 *
 * - `type: 'text'`: the error code with its arguments.
 * - `type: 'generic'`: the text of `ra.notification.http_error`.
 * - `type: 'none'`: nothing.
 *
 * `generic` applies when the sentence of a 5xx is not complete, or when an error with no code
 * is a text and its status is 500 or higher, or it is an `Error` other than an `AbortError`.
 * `none` applies to an `AbortError` below 500, and to anything else with no code.
 *
 * `options` override the notification type and the arguments (`messageArgs`).
 *
 * The returned function changes with the i18n provider object.
 * Build the provider once, outside the render.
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
      const text = ErrorText.resolve({
        error,
        translate,
        ...(options && Object.hasOwn(options, 'messageArgs')
          ? { messageArgs: options.messageArgs }
          : {}),
      });

      if (text.type === 'none') {
        return;
      }

      notify(text.key, {
        type: 'error',
        messageArgs: text.type === 'text' ? text.args : undefined,
        ...options,
      });
    },
    [notify, translate],
  );
};
