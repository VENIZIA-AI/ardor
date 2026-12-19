/** `over` unless it is `undefined`, then `base`. */
export const preferDefined = <T>(opts: {
  over: T | undefined;
  base: T | undefined;
}): T | undefined => {
  if (opts.over === undefined) {
    return opts.base;
  }

  return opts.over;
};
