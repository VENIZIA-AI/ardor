import { getError } from '@venizia/ignis-inversion';

import type { IStorageCodec } from '#src/common/index';

/**
 * The codecs `BrowserStorage` takes, in place of its JSON default.
 */
export class StorageCodec {
  /** A bare string, not JSON. Create once; outside `allowed`, decode and encode throw. */
  static text<TText extends string = string>(
    opts: { allowed?: ReadonlyArray<TText> } = {},
  ): IStorageCodec<TText> {
    const { allowed } = opts;

    const isAllowed = (text: string): text is TText => {
      return (
        !allowed ||
        allowed.some((item) => {
          return item === text;
        })
      );
    };

    const check = (text: string): TText => {
      if (!isAllowed(text)) {
        throw getError({ message: '[StorageCodec.text] The text is not in the allowed list' });
      }

      return text;
    };

    return { encode: check, decode: check };
  }
}
