/**
 * SPIKE: what the host gives a module to follow the address bar. Paths are relative to the module's `basePath` and keep the
 * query string (`/items?filter=...`). The host is the only writer of the address bar.
 */
export interface INavigation {
  /** The path now: relative to `basePath`, with its query string. */
  readonly path: string;
  /** Calls `fn` with each new path the host reaches (a link of the shell, Back, Forward). Answers the function that stops it. */
  subscribe(fn: (path: string) => void): () => void;
  /** Asks the host to move to a path of this module. */
  navigate(opts: { path: string; isReplace?: boolean }): unknown;
}

export const isNavigation = (value: unknown): value is INavigation => {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'path') === 'string' &&
    typeof Reflect.get(value, 'subscribe') === 'function' &&
    typeof Reflect.get(value, 'navigate') === 'function'
  );
};

/** What a module reads from the props its outlet passed. */
export const readBridge = (
  props: Record<string, unknown> | undefined,
): { navigation?: INavigation; shape: string } => {
  const navigation = props?.navigation;
  const shape = props?.shape;

  return {
    navigation: isNavigation(navigation) ? navigation : undefined,
    shape: shape === 'A' || shape === 'B' ? shape : 'own',
  };
};

/** The part of a react-router data router that `syncRoute` uses. */
export interface ISyncRouter {
  readonly basename?: string;
  readonly state: {
    readonly historyAction: string;
    readonly location: { readonly pathname: string; readonly search: string };
  };
  subscribe(
    listener: (state: {
      readonly historyAction: string;
      readonly location: { readonly pathname: string; readonly search: string };
    }) => void,
  ): () => void;
  navigate(to: string): unknown;
}

/** Shape B: keeps a memory data router and the host's address bar in step. Answers the function that stops it. */
export const syncRoute = (opts: { navigation: INavigation; router: ISyncRouter }): (() => void) => {
  const { navigation, router } = opts;

  const relative = (location: { pathname: string; search: string }): string => {
    const base = router.basename === undefined || router.basename === '/' ? '' : router.basename;
    const pathname = location.pathname.startsWith(base)
      ? location.pathname.slice(base.length)
      : location.pathname;

    return `${pathname || '/'}${location.search}`;
  };

  let last = relative(router.state.location);

  const stopRouter = router.subscribe((state) => {
    const next = relative(state.location);

    if (next === last) {
      return;
    }

    last = next;
    navigation.navigate({ path: next, isReplace: state.historyAction === 'REPLACE' });
  });
  const stopHost = navigation.subscribe((path) => {
    if (path === last) {
      return;
    }

    last = path;
    router.navigate(path);
  });

  return () => {
    stopRouter();
    stopHost();
  };
};
