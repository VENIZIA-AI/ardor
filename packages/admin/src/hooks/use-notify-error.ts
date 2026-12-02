import React from 'react';

import type { ApplicationError } from '@venizia/ignis-inversion';
import type { NotificationOptions, NotificationType } from 'ra-core';
import { useNotify, useTranslate } from 'ra-core';

import { ErrorText } from '@/common/error-text';

/**
 * Returns a function that shows an error notification for an `ApplicationError`, with the text
 * `ErrorText.resolve` chooses: the code with its arguments (type `text`), or
 * `ra.notification.http_error` (type `generic`: for a 5xx whose sentence is not complete, and for
 * an error with no code that is a text when its status is 500 or higher or it is an `Error` other
 * than an `AbortError`), or nothing (type `none`: an `AbortError` below 500 and anything else with
 * no code). `options` override the type and the arguments. The function changes with the i18n provider object: build the provider once, outside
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
