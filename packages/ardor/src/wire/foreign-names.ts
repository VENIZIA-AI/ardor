import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

/** The rule for the name of a remote: the host list, the scope attribute and the renamed keyframes all use it. */
export class ForeignNames {
  static readonly PATTERN = /^[a-z][a-z0-9_-]*$/;

  static readonly RULE = 'a name starts with a-z and holds only a-z, 0-9, _ and -';

  static isValid(opts: { name: unknown }): boolean {
    return typeof opts.name === 'string' && ForeignNames.PATTERN.test(opts.name);
  }

  static assert(opts: { name: string; scope: string }): void {
    if (ForeignNames.isValid({ name: opts.name })) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.BadRequest,
      message: `[${opts.scope}] name '${opts.name}' is not valid | ${ForeignNames.RULE}`,
    });
  }
}
