import { Parser } from '@venizia/ignis-helpers/core';
import type { StringMap } from 'ra-core';

/**
 * Merges `source` into `target` and answers the dotted keys it left out, each after `prefix`, in
 * `skipped` when given. A message only replaces a message and a group only merges with a group, so
 * what `target` already holds keeps its shape; a new key takes a message or a group of them. An
 * array, a number or `null` is left out, an `undefined` never overwrites and `__proto__` is dropped.
 * The source is not changed.
 */
export const mergeMessages = (opts: {
  target: StringMap;
  source: object;
  prefix?: string;
  skipped?: Array<string>;
}): Array<string> => {
  const { target, source, prefix = '', skipped = [] } = opts;

  const sourceEntries = Object.entries(source);

  for (const [key, value] of sourceEntries) {
    if (key === '__proto__' || value === undefined) {
      continue;
    }

    const path = `${prefix}${key}`;
    const current = Object.hasOwn(target, key) ? target[key] : undefined;

    if (typeof value === 'string' && (current === undefined || typeof current === 'string')) {
      target[key] = value;
      continue;
    }

    if (Parser.isPlainRecord(value) && typeof current !== 'string') {
      const group: StringMap = current ?? {};
      target[key] = group;
      mergeMessages({ target: group, source: value, prefix: `${path}.`, skipped });
      continue;
    }

    skipped.push(path);
  }

  return skipped;
};
