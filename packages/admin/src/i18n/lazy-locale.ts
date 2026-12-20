/**
 * Which locales an i18n provider still has to load, asked by `Feature` without knowing the provider:
 * `DefaultI18nProvider` registers the check for the provider it builds.
 */
export class LazyLocale {
  private static readonly checks = new WeakMap<object, (opts: { locale: string }) => boolean>();

  static register(opts: {
    provider: object;
    isPending: (opts: { locale: string }) => boolean;
  }): void {
    LazyLocale.checks.set(opts.provider, opts.isPending);
  }

  static isPending(opts: { provider: object; locale: string }): boolean {
    const check = LazyLocale.checks.get(opts.provider);

    return check ? check({ locale: opts.locale }) : false;
  }
}
