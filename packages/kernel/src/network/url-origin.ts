import { LoggerFactory, UrlBuilder } from '@venizia/ignis-helpers/core';

/** Compares where a request goes with a base URL. Not in the `utilities` index: no package export reaches it. */
export class UrlOrigin {
  private static readonly logger = LoggerFactory.getLogger([UrlOrigin.name]);

  /**
   * Whether `url` is on the origin (scheme, host, port) of `baseUrl`, resolved as a request URL is, a
   * relative one against the page. `false` when either cannot be resolved to an origin.
   */
  static isSame(opts: { url: string; baseUrl: string }): boolean {
    try {
      const base = UrlBuilder.join({
        baseUrl: opts.baseUrl,
        paths: [],
        scope: UrlOrigin.name,
      });

      // A scheme with no origin of its own reads `null` for every host.
      return base.origin !== 'null' && new URL(opts.url).origin === base.origin;
    } catch {
      // A fixed text: an error from a URL can quote it, and a URL can hold credentials.
      UrlOrigin.logger.warn('[isSame] No origin to compare, not the same origin');

      return false;
    }
  }
}
