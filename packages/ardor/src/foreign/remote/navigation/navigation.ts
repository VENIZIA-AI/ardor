import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { IForeignNavigation } from '../../wire/common/types.ts';
import { ForeignPath } from '../../wire/path.ts';

const LOG_SCOPE = 'ForeignNavigation';

/** The part of a router's state that `ForeignNavigation.syncRoute` reads. */
export interface IForeignNavigationRouterState {
  readonly historyAction: string;
  readonly location: { readonly pathname: string; readonly search: string };
  readonly blockers: ReadonlyMap<string, { readonly state: string }>;
}

/** The part of a react-router data router (`createMemoryRouter`) that `ForeignNavigation.syncRoute` uses. */
export interface IForeignNavigationRouter {
  readonly basename?: string;
  readonly state: IForeignNavigationRouterState;
  subscribe(listener: (state: IForeignNavigationRouterState) => void): () => void;
  navigate(to: string, opts?: { replace?: boolean }): unknown;
}

/** What `ForeignNavigation.syncRoute` takes. */
export interface IForeignNavigationSyncRouteOptions {
  /** What the remote's `render` got from the host. */
  navigation: IForeignNavigation;
  /** A memory router with the remote's `basePath` as its basename, started at `navigation.path`. */
  router: IForeignNavigationRouter;
}

/** The route of a remote that runs in the shell's own page. */
export class ForeignNavigation {
  /**
   * Keeps the remote's memory router and the shell's address bar on one route, both ways. A move the remote's router
   * blocks and the user refuses takes the shell back. Answers the function that stops it.
   * `navigate(-1)` of the remote's router adds an entry, and `location.state` is lost when Back returns to a route.
   */
  static syncRoute(opts: IForeignNavigationSyncRouteOptions): () => void {
    const { navigation, router } = opts;
    const base = ForeignPath.base({ basePath: router.basename ?? '/' });

    const read = (state: IForeignNavigationRouterState): string => {
      const { pathname, search } = state.location;

      return (
        ForeignPath.split({ base, location: state.location })?.path ??
        ForeignPath.normalize({ path: `${pathname}${search}` })
      );
    };

    if (!ForeignPath.split({ base, location: router.state.location })) {
      LoggerFactory.getLogger([LOG_SCOPE]).warn(
        'The router starts outside its basename | start it at the base path followed by navigation.path | Path: %s | Basename: %s',
        router.state.location.pathname,
        router.basename,
      );
    }

    let { location } = router.state;
    let isBlocked = false;

    const report = (isReplace: boolean): void => {
      navigation.navigate({ path: read(router.state), isReplace });
    };

    const stopRouter = router.subscribe((state) => {
      const wasBlocked = isBlocked;

      isBlocked = [...state.blockers.values()].some((blocker) => {
        return blocker.state !== 'unblocked';
      });

      // A new location object is a finished move, also when a redirect ends on the page the remote is on.
      if (state.location !== location) {
        location = state.location;
        report(state.historyAction === 'REPLACE');
      } else if (wasBlocked && !isBlocked) {
        report(true);
      }
    });
    const stopHost = navigation.subscribe((moved) => {
      router.navigate(moved.path, { replace: true });
    });

    report(true);

    return () => {
      stopRouter();
      stopHost();
    };
  }
}
