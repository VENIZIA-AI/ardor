/** Paths under the base path the shell shows a remote at. */
export class ForeignPath {
  /** A base path without its last slash, so `/` is empty and `base + path` is a path. */
  static base(opts: { basePath: string }): string {
    return opts.basePath.replace(/\/+$/, '');
  }

  /** The path below `base`, or `undefined` when `pathname` is not under it: `/m/10` is not under `/m/1`. */
  static below(opts: { base: string; pathname: string }): string | undefined {
    const { base, pathname } = opts;

    if (pathname !== base && !pathname.startsWith(`${base}/`)) {
      return undefined;
    }

    return pathname.slice(base.length) || '/';
  }
}
