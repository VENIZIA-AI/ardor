import { ApplicationError } from '@venizia/ignis-inversion';

import { SESSION_CHANGED_CODE } from '@venizia/ardor-kernel';
import type { IDataProvider } from '#src/common/index';
import { WireMethods } from '#src/common/wire-methods';

/** The `checkAuth` request of `DefaultAuthProvider` and the reading of the errors it and `checkError` get; none of it needs the state of the provider. */
export class SessionCheck {
  /** Whether it is the 401 of a request whose session has ended since (`SESSION_CHANGED_CODE`). */
  static isSessionChanged(opts: { error: unknown }): boolean {
    const { error } = opts;

    return (
      ApplicationError.isApplicationError(error) && error.normalized.code === SESSION_CHANGED_CODE
    );
  }

  /** react-admin's `HttpError` has `status`, the data provider's `ApplicationError` has `statusCode`. */
  static readStatus(opts: { error: unknown }): unknown {
    const { error } = opts;

    if (typeof error !== 'object' || error === null) {
      return undefined;
    }

    const status = 'status' in error ? error.status : undefined;

    return status ?? ('statusCode' in error ? error.statusCode : undefined);
  }

  /** The `checkAuth` request. `isStale` is a 401 that answers a user who is gone (`SESSION_CHANGED_CODE`): it has no answer. */
  static async askCheckAuth(opts: { dataProvider: IDataProvider; resource: string }) {
    try {
      const response = await opts.dataProvider.send({
        resource: opts.resource,
        params: { method: WireMethods.GET },
      });

      return { response, isStale: false };
    } catch (error) {
      if (SessionCheck.isSessionChanged({ error })) {
        return { response: undefined, isStale: true };
      }

      throw error;
    }
  }
}
