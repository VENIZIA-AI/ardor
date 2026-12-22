/** Text without its percent encoding; a `%` that starts no valid sequence leaves the text as it is. */
const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Paths under the base path the shell shows a remote at. */
export class ForeignPath {
  /** A base path without its last slash, so `/` is empty and `base + path` is a path. */
  static base(opts: { basePath: string }): string {
    return opts.basePath.replace(/\/+$/, '');
  }

  /** A path and its query as the address bar writes them, so two spellings of one path compare equal. */
  static normalize(opts: { path: string }): string {
    const { pathname, search } = new URL(opts.path.replace(/^\/*/, '/'), 'http://localhost');

    return `${pathname}${search}`;
  }

  /**
   * Splits a location at `base`, encoded or not: `base` as the location spells it, and the path below it. Answers
   * `undefined` when the location is not under `base`: `/m/10` is not under `/m/1`.
   */
  static split(opts: {
    base: string;
    location: { readonly pathname: string; readonly search: string };
  }): { base: string; path: string } | undefined {
    const { base, location } = opts;
    const parents = base.split('/');
    const parts = location.pathname.split('/');

    const isUnder = parents.every((parent, index) => {
      return decode(parent) === decode(parts[index] ?? '');
    });

    if (!isUnder) {
      return undefined;
    }

    const below = parts.slice(parents.length).join('/');

    return {
      base: parts.slice(0, parents.length).join('/'),
      path: ForeignPath.normalize({ path: `/${below}${location.search}` }),
    };
  }
}
