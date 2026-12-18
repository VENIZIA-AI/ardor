import { LoggerFactory, UrlBuilder } from '@venizia/ignis-helpers/core';

/** Compares where a request goes with a base URL. Not in the `utilities` index: no package export reaches it. */
export class URLOrigin {
  private static readonly logger = LoggerFactory.getLogger([URLOrigin.name]);

  /**
   * Whether `url` is on the origin (scheme, host, port) of `baseURL`, resolved as a request URL is, a
   * relative one against the page. `false` when either cannot be resolved to an origin.
   */
  static isSame(opts: { url: string; baseURL: string }): boolean {
    try {
      const base = UrlBuilder.join({
        baseUrl: opts.baseURL,
        paths: [],
        scope: URLOrigin.name,
      });

      // A scheme with no origin of its own reads `null` for every host.
      return base.origin !== 'null' && new URL(opts.url).origin === base.origin;
    } catch {
      // A fixed text: an error from a URL can quote it, and a URL can hold credentials.
      URLOrigin.logger.warn('[isSame] No origin to compare, not the same origin');

      return false;
    }
  }
}
