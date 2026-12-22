import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { ForeignScopes } from '../../wire/common/constants/index.ts';
import type { IForeignNavigation } from '../../wire/common/types.ts';
import { ForeignPath } from '../../wire/path.ts';
import type { IForeignLocation, IForeignNavigate } from '../common/types.ts';

/** What the shell passes to the outlet on each render. */
export interface IForeignHostRoute {
  location: IForeignLocation;
  navigate: IForeignNavigate;
}

export interface IForeignHostNavigationOptions extends IForeignHostRoute {
  basePath: string;
}

/** The entry of the browser history the page is on; `undefined` without the Navigation API. */
const entryIndex = (): number | undefined => {
  return globalThis.navigation?.currentEntry?.index;
};

/** The shell's side of the route of one mounted remote: `navigation` is what the remote gets. */
export class ForeignHostNavigation {
  readonly navigation: IForeignNavigation;
  private readonly base: string;
  private readonly listeners = new Set<(opts: { path: string }) => void>();
  private navigateShell: IForeignNavigate;
  /** The path the shell shows. */
  private path: string;
  /** The path the remote said it is on. */
  private remotePath: string;
  /** The last path both were on, and its history entry. */
  private agreed: { path: string; index: number | undefined };
  /** The last move of the remote, until the shell renders it or refuses it; `isSettled` once `navigate` ended. */
  private requested: { path: string; isSettled: boolean } | undefined;
  /** False for a shell whose router does not write the address bar (a memory router): a refused move is not seen then. */
  private readonly isOnAddressBar: boolean;
  private isClosed = false;

  constructor(opts: IForeignHostNavigationOptions) {
    this.base = ForeignPath.base({ basePath: opts.basePath });
    this.path = this.read({ location: opts.location }) ?? '/';
    this.remotePath = this.path;
    this.agreed = { path: this.path, index: entryIndex() };
    this.isOnAddressBar = globalThis.location.href.includes(
      new URL(opts.location.pathname, globalThis.location.origin).pathname,
    );
    this.navigateShell = opts.navigate;

    const readPath = (): string => {
      return this.path;
    };

    this.navigation = {
      get path() {
        return readPath();
      },
      subscribe: (listener) => {
        this.listeners.add(listener);

        return () => {
          this.listeners.delete(listener);
        };
      },
      navigate: (moved) => {
        this.follow(moved);
      },
    };
  }

  /** Takes what the shell rendered. */
  update(opts: IForeignHostRoute): void {
    this.navigateShell = opts.navigate;

    const path = this.read({ location: opts.location });

    if (path === undefined || path === this.path) {
      return;
    }

    this.path = path;

    // A render on the way to the last move is not where the shell stays.
    if (this.requested && this.requested.path !== path && !this.requested.isSettled) {
      return;
    }

    this.requested = undefined;
    this.publish();
  }

  close(): void {
    this.isClosed = true;
    this.listeners.clear();
  }

  private publish(): void {
    const { path } = this;

    if (path === this.remotePath) {
      this.agree();

      return;
    }

    for (const listener of this.listeners) {
      listener({ path });
    }
  }

  private follow(opts: { path: string; isReplace?: boolean }): void {
    const { path, isReplace } = opts;

    if (this.isClosed) {
      return;
    }

    this.remotePath = path;

    if (path === (this.requested?.path ?? this.path)) {
      if (this.requested === undefined) {
        this.agree();
      }

      return;
    }

    const isRefusal = this.requested === undefined && path === this.agreed.path;
    const index = entryIndex();

    if (
      isRefusal &&
      this.agreed.index !== undefined &&
      index !== undefined &&
      this.agreed.index !== index
    ) {
      this.navigateShell(this.agreed.index - index);

      return;
    }

    this.move({ path, isReplace: isRefusal || isReplace });
  }

  /**
   * The shell's router may refuse the move (a blocker), and then nothing renders. The address bar tells: it is written
   * before `navigate` settles, while the render of the new location has no fixed place in time.
   */
  private move(opts: { path: string; isReplace?: boolean }): void {
    const { path, isReplace } = opts;
    const requested = { path, isSettled: false };

    this.requested = requested;

    const { href } = globalThis.location;
    const to = `${this.base}${path === '/' && this.base ? '' : path}`;

    Promise.resolve(this.navigateShell(to, { replace: isReplace }))
      .catch((error: unknown) => {
        LoggerFactory.getLogger([ForeignScopes.OUTLET]).error(
          'The shell failed to navigate | Path: %s | Error: %o',
          to,
          error,
        );
      })
      .finally(() => {
        requested.isSettled = true;

        const isRefused = this.isOnAddressBar && globalThis.location.href === href;

        if (this.requested === requested && isRefused) {
          this.requested = undefined;
          this.publish();
        }
      });
  }

  private agree(): void {
    this.agreed = { path: this.path, index: entryIndex() };
  }

  private read(opts: { location: IForeignLocation }): string | undefined {
    const { pathname, search } = opts.location;
    const path = ForeignPath.below({ base: this.base, pathname });

    return path === undefined ? undefined : `${path}${search}`;
  }
}
