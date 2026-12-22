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
  /** What the shell rendered last: a router gives a new object for each navigation. */
  private location: IForeignLocation;
  /** The path the shell shows. */
  private path: string;
  /** The path the remote said it is on. */
  private remotePath: string;
  /** The last path both were on, and its history entry. */
  private agreed: { path: string; index: number | undefined };
  /** The moves of the remote the shell has neither rendered nor refused, oldest first; `href` is the address before. */
  private moves = new Array<{ path: string; href: string }>();
  /** The last move that was taken for a refused one. */
  private refused: { path: string; href: string } | undefined;
  /** The shell moved while no remote listened. */
  private isUntold = false;
  /** False for a shell whose router does not write the address bar (a memory router): a refused move is not seen then. */
  private isOnAddressBar: boolean;
  private isClosed = false;

  constructor(opts: IForeignHostNavigationOptions) {
    const base = ForeignPath.base({ basePath: opts.basePath });
    const start = ForeignPath.split({ base, location: opts.location });

    if (!start) {
      LoggerFactory.getLogger([ForeignScopes.OUTLET]).warn(
        'The location is not under the base path, so the routes are not kept in step | Location: %s | Base path: %s',
        opts.location.pathname,
        opts.basePath,
      );
    }

    this.base = start?.base ?? base;
    this.path = start?.path ?? '/';
    this.remotePath = this.path;
    this.agreed = { path: this.path, index: entryIndex() };
    this.isOnAddressBar = globalThis.location.href.includes(
      new URL(opts.location.pathname, globalThis.location.origin).pathname,
    );
    this.navigateShell = opts.navigate;
    this.location = opts.location;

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

    const isNavigated = opts.location !== this.location;

    this.location = opts.location;

    const path = ForeignPath.split({ base: this.base, location: opts.location })?.path;

    // The remote can move away and back before the shell renders: the end of its moves is then the path of before.
    const isEndOfMoves = isNavigated && path === this.moves.at(-1)?.path;

    if (path === undefined || (path === this.path && !isEndOfMoves)) {
      return;
    }

    this.path = path;

    if (path === this.refused?.path && globalThis.location.href === this.refused.href) {
      this.isOnAddressBar = false;
    }

    const index = this.moves.findLastIndex((move) => {
      return move.path === path;
    });

    this.moves = index < 0 ? [] : this.moves.slice(index + 1);

    // A render on the way to a later move of the remote is not where the shell stays.
    if (this.moves.length === 0) {
      this.publish();
    }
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

    this.isUntold = this.listeners.size === 0;

    for (const listener of this.listeners) {
      listener({ path });
    }
  }

  private follow(opts: { path: string; isReplace?: boolean }): void {
    const { isReplace } = opts;

    if (this.isClosed) {
      return;
    }

    const path = ForeignPath.normalize({ path: opts.path });
    const pending = this.moves.at(-1);

    this.remotePath = path;

    if (path === (pending?.path ?? this.path)) {
      if (!pending) {
        this.agree();
      }

      return;
    }

    // A remote that starts to listen after the shell moved is behind: it did not refuse the move.
    if (this.isUntold && this.listeners.size > 0) {
      this.publish();

      return;
    }

    const isRefusal = !pending && path === this.agreed.path;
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
    const { href } = globalThis.location;
    const move = { path, href };

    this.moves.push(move);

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
        const index = this.moves.indexOf(move);

        if (index < 0 || !this.isOnAddressBar || globalThis.location.href !== href) {
          return;
        }

        this.moves.splice(index, 1);
        this.refused = move;

        if (this.moves.length === 0) {
          this.publish();
        }
      });
  }

  private agree(): void {
    this.agreed = { path: this.path, index: entryIndex() };
    this.isUntold = false;
  }
}
