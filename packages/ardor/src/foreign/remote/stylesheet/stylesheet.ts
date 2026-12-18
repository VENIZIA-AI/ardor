import { ForeignAttributes, ForeignErrorCodes } from '../../wire/common/constants/index.ts';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

/** What a remote tells `ForeignStylesheets` about itself. */
export interface IForeignStylesheetsOptions {
  /** The federation name of the remote build: the build lists the stylesheets of an expose under it. */
  name: string;
  /** The expose key of the module that is mounted, as the build lists it. */
  expose: string;
}

/** The two elements `attach()` makes. */
export interface IForeignStylesheetsAttachment {
  /** Where the application renders. */
  mountElement: HTMLElement;
  /** Where its portals render: the UI kit is given this element. */
  portalContainer: HTMLElement;
}

interface ISharedStylesheets {
  links: HTMLLinkElement[];
  ready: Promise<HTMLLinkElement[]>;
  count: number;
}

interface IStylesheetsHold {
  key: string;
  entry: ISharedStylesheets;
  isReleased: boolean;
  /** Set while `attach` waits; `detach` aborts it so the wait ends at once. */
  pending?: AbortController;
}

interface IForeignStylesheetsOwned {
  mountElement: HTMLElement;
  portalHost: HTMLElement;
  observer: MutationObserver;
}

/** What a remote application needs of its stylesheets: attach them into a container, then detach them. */
export interface IForeignStylesheets {
  /** Copies the remote's stylesheets into `container` and answers the elements to render into. */
  attach(opts: { container: HTMLElement }): Promise<IForeignStylesheetsAttachment>;
  /** Removes what `attach` added. */
  detach(): void;
}

/**
 * Owns the CSS of one remote while it is mounted. The build wraps the CSS in
 * `@scope ([data-foreign-scope="<name>"])` and rewrites `:root.dark` and `html.dark` to `:scope.dark`, so the
 * scope attribute sits on the mount element and on the portal container, the two elements that carry the
 * copied `<html>` class and data attributes. This class adds the `<link>` of each stylesheet the build lists,
 * once per remote name and expose with a use count, and removes them when the last holder leaves. In dev the
 * list is empty: the dev server injects the styles itself. One instance serves one mount.
 */
export class ForeignStylesheets implements IForeignStylesheets {
  private static readonly shared = new Map<string, ISharedStylesheets>();

  private owned: IForeignStylesheetsOwned | undefined;
  private hold: IStylesheetsHold | undefined;

  constructor(private readonly opts: IForeignStylesheetsOptions) {}

  private static keyOf(opts: { name: string; expose: string }) {
    return JSON.stringify([opts.name, opts.expose]);
  }

  /**
   * Loads the stylesheets and creates the mount element and the portal container. Rejects when this
   * instance is already attached or attaching, when a stylesheet cannot load, and when `detach` runs
   * before the stylesheets are ready; the hold on the shared links is released once in every path.
   */
  async attach(opts: { container: HTMLElement }): Promise<IForeignStylesheetsAttachment> {
    if (this.hold || this.owned) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        message:
          '[ForeignStylesheets] already attached | create one instance per mount, or detach first',
      });
    }

    const hold = this.acquire();
    const pending = new AbortController();
    hold.pending = pending;
    this.hold = hold;

    try {
      await Promise.race([hold.entry.ready, this.aborted({ signal: pending.signal })]);
    } catch (error) {
      this.release({ hold });
      throw error;
    } finally {
      hold.pending = undefined;
    }

    if (this.hold !== hold) {
      throw this.detachedError();
    }

    const mountElement = this.child({ parent: opts.container });
    const portalHost = document.body.appendChild(document.createElement('div'));
    const portalContainer = this.child({ parent: portalHost });
    const observer = new MutationObserver(() => {
      this.copyAttributes({ to: mountElement });
      this.copyAttributes({ to: portalContainer });
    });
    observer.observe(document.documentElement, { attributes: true });
    this.owned = { mountElement, portalHost, observer };

    return { mountElement, portalContainer };
  }

  /** Removes the elements this instance created and releases its hold; safe when nothing is attached. */
  detach() {
    const owned = this.owned;
    this.owned = undefined;

    if (owned) {
      owned.observer.disconnect();
      owned.mountElement.remove();
      owned.portalHost.remove();
    }

    const hold = this.hold;

    if (hold) {
      this.release({ hold });
      hold.pending?.abort();
    }
  }

  private detachedError() {
    return getError({
      statusCode: HTTP.ResultCodes.RS_4.Conflict,
      message: '[ForeignStylesheets] detached while attaching | attach again',
    });
  }

  private aborted(opts: { signal: AbortSignal }) {
    return new Promise<never>((_resolve, reject) => {
      opts.signal.addEventListener(
        'abort',
        () => {
          reject(this.detachedError());
        },
        { once: true },
      );
    });
  }

  private urls() {
    const list: unknown = Reflect.get(window, `css__${this.opts.name}__${this.opts.expose}`);
    const urls: string[] = [];

    if (!Array.isArray(list)) {
      return urls;
    }

    for (const item of list) {
      if (typeof item === 'string') {
        urls.push(item);
      }
    }

    return urls;
  }

  private acquire(): IStylesheetsHold {
    const key = ForeignStylesheets.keyOf(this.opts);
    const existing = ForeignStylesheets.shared.get(key);

    if (existing) {
      existing.count += 1;

      return { key, entry: existing, isReleased: false };
    }

    const links: HTMLLinkElement[] = [];
    const loads: Promise<HTMLLinkElement>[] = [];
    const urls = this.urls();

    for (const href of urls) {
      const link = document.createElement('link');
      links.push(link);
      loads.push(this.load({ link, href }));
    }

    const entry: ISharedStylesheets = { links, ready: Promise.all(loads), count: 1 };
    ForeignStylesheets.shared.set(key, entry);

    return { key, entry, isReleased: false };
  }

  private release(opts: { hold: IStylesheetsHold }) {
    if (this.hold === opts.hold) {
      this.hold = undefined;
    }

    if (opts.hold.isReleased) {
      return;
    }

    opts.hold.isReleased = true;
    const { key, entry } = opts.hold;
    entry.count -= 1;

    if (entry.count > 0) {
      return;
    }

    if (ForeignStylesheets.shared.get(key) === entry) {
      ForeignStylesheets.shared.delete(key);
    }

    for (const link of entry.links) {
      link.remove();
    }
  }

  private load(opts: { link: HTMLLinkElement; href: string }) {
    return new Promise<HTMLLinkElement>((resolve, reject) => {
      opts.link.addEventListener(
        'load',
        () => {
          resolve(opts.link);
        },
        { once: true },
      );
      opts.link.addEventListener(
        'error',
        () => {
          opts.link.remove();
          reject(
            getError({
              statusCode: HTTP.ResultCodes.RS_5.BadGateway,
              messageCode: ForeignErrorCodes.STYLESHEET_UNREADABLE,
              message: `[ForeignStylesheets] cannot load a stylesheet of "${this.opts.name}" from ${opts.href} | check that the remote build is served and the URL is reachable`,
            }),
          );
        },
        { once: true },
      );
      opts.link.rel = 'stylesheet';
      opts.link.href = opts.href;
      document.head.appendChild(opts.link);
    });
  }

  private child(opts: { parent: HTMLElement }) {
    const child = opts.parent.appendChild(document.createElement('div'));
    child.style.display = 'contents';
    child.setAttribute(ForeignAttributes.SCOPE, this.opts.name);
    this.copyAttributes({ to: child });

    return child;
  }

  private isCopied(opts: { name: string }) {
    return (
      opts.name === 'class' ||
      (opts.name.startsWith('data-') && opts.name !== ForeignAttributes.SCOPE)
    );
  }

  /** The `<html>` class and data attributes follow onto the child, so a `.dark` token block keeps matching. */
  private copyAttributes(opts: { to: HTMLElement }) {
    const root = document.documentElement;
    const stale = opts.to.getAttributeNames().filter((name) => {
      return this.isCopied({ name });
    });
    const fresh = root.getAttributeNames().filter((name) => {
      return this.isCopied({ name });
    });

    for (const name of stale) {
      opts.to.removeAttribute(name);
    }

    for (const name of fresh) {
      opts.to.setAttribute(name, root.getAttribute(name) ?? '');
    }
  }
}
