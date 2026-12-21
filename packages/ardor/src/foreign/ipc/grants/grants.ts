import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { IPCErrorCodes } from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';

/** What a grant provider is asked: which scopes `from` holds at `to` (a remote's list name, or `host`). */
export interface IIPCGrantQuery {
  from: string;
  to: string;
}

/** Decides at run time what a caller holds at a target. The shell asks it before it serves a command that has a `scope`. */
export interface IIPCGrantProvider {
  /** Answers the scopes `from` holds at `to`; none when nothing is granted. It is called on every scoped call, so a slow provider caches inside itself. */
  resolve(opts: IIPCGrantQuery): TValueOrPromise<readonly string[]>;
}

/** The base of a grant provider that reads its rules where it wants (a store, a token); the component builds it through DI. */
export abstract class BaseIPCGrantProvider implements IIPCGrantProvider {
  abstract resolve(opts: IIPCGrantQuery): TValueOrPromise<readonly string[]>;
}

/** One rule: `from` holds `scope` at `to`. */
export interface IIPCGrantRule extends IIPCGrantQuery {
  scope: readonly string[];
}

/** A fixed list of rules, matched exactly: there is no wildcard, a case that needs one writes a `BaseIPCGrantProvider`. */
export class IPCGrantRules extends BaseIPCGrantProvider {
  private readonly rules: readonly IIPCGrantRule[];

  /** Throws `422 ipc.invalid` for a rule with a blank `from`, `to` or scope value. */
  constructor(opts: { rules: readonly IIPCGrantRule[] }) {
    super();

    for (const rule of opts.rules) {
      const texts = [rule.from, rule.to, ...rule.scope];

      if (
        texts.some((text) => {
          return text.trim() === '';
        })
      ) {
        throw IPCErrorFactory.create({
          code: IPCErrorCodes.INVALID,
          message: `[IPCGrantRules] a rule of '${rule.from}' has a blank name or scope | write each rule with text`,
        });
      }
    }

    this.rules = opts.rules;
  }

  resolve(opts: IIPCGrantQuery): readonly string[] {
    const held = this.rules
      .filter((rule) => {
        return rule.from === opts.from && rule.to === opts.to;
      })
      .flatMap((rule) => {
        return rule.scope;
      });

    return [...new Set(held)];
  }
}
