import React from 'react';

import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { Container } from '@venizia/ignis-inversion';
import { QueryClient } from '@tanstack/react-query';
import {
  Authenticated,
  CanAccess,
  CoreAdmin,
  CustomRoutes,
  type I18nProvider,
  Navigate,
  Resource,
  type ResourceProps,
  useBasename,
} from 'ra-core';
import { Provider as ReduxProvider } from 'react-redux';
import { Outlet, Route } from 'react-router-dom';

import {
  type TArdorRoute,
  type TFeature,
  Feature,
  MountedFeaturesContext,
} from '#src/feature/registry';
import { getError } from '@venizia/ignis-inversion';
import { CoreBindings, type DefaultAuthService } from '@venizia/ardor-kernel';
import { ApplicationContext } from '@venizia/ardor-react';
import type { IArdorApplicationProps } from '#src/common/types';
import { AccessDeniedPage } from '#src/auth/access-denied';
import { ApplicationProvider } from './providers.ts';

/** Sends a user who may not open a route to the access-denied page, where a denied resource lands too. */
const AccessDeniedRedirect = () => {
  const basename = useBasename();

  return <Navigate to={`${basename}/access-denied`} replace />;
};

/**
 * A `show` or `edit` page behind its own access check: react-admin's controller sends `getOne` even for
 * a denied user. The page is an element, so React keeps the user's page mounted across renders.
 */
const guardPage = (opts: {
  resource: string;
  action: 'show' | 'edit';
  page: ResourceProps['show'];
}): ResourceProps['show'] => {
  const { resource, action, page } = opts;

  if (!page) {
    return page;
  }

  const content = React.isValidElement(page) ? page : React.createElement(page);

  return (
    <CanAccess resource={resource} action={action} accessDenied={<AccessDeniedRedirect />}>
      {content}
    </CanAccess>
  );
};

/**
 * A route as react-router reads it. With `access`, the page is wrapped in sign-in and permission
 * checks, with `auth: { use: true }` in a sign-in check: a custom route has neither in react-admin.
 * Each page has its own `Suspense`, so a lazy page leaves the layout mounted while it loads.
 */
const renderRoute = (opts: {
  route: TArdorRoute;
  suspense: React.ReactNode;
  /** The app sets `requireAuth`: react-admin guards the pages of the layout, not the routes outside it. */
  isRequireAuth: boolean;
}) => {
  const { access, auth, layout, ...routeProps } = opts.route;
  const { Component, element, ...rest } = routeProps;
  const key = routeProps.id ?? routeProps.path;
  const page = (
    <React.Suspense fallback={opts.suspense}>
      {element ?? (Component ? <Component /> : <Outlet />)}
    </React.Suspense>
  );

  // A route outside the layout is open under `requireAuth` too, unless it says `auth: { use: false }` on purpose.
  const isGuardedByApp = layout?.use === false && opts.isRequireAuth && auth?.use !== false;

  if (!access && auth?.use !== true && !isGuardedByApp) {
    return <Route key={key} {...rest} element={page} />;
  }

  return (
    <Route
      key={key}
      {...rest}
      element={
        <Authenticated>
          {access ? (
            <CanAccess
              resource={access.resource}
              action={access.action}
              accessDenied={<AccessDeniedRedirect />}
            >
              {page}
            </CanAccess>
          ) : (
            page
          )}
        </Authenticated>
      }
    />
  );
};

/**
 * A route with `access`, or with `auth: { use: true }`, is open when nothing can answer it: react-admin treats a
 * missing auth provider as everyone signed in, and a provider with no `canAccess` allows every page. Failing at
 * mount keeps the route closed. `auth: { use: true }` asks for sign-in only, so it needs no permission provider.
 * `requireAuth` promises sign-in for every page, so it fails the same way when there is no auth provider.
 */
const assertAccessRoutesCanBeChecked = (opts: {
  routes: Array<TArdorRoute>;
  authProvider?: object;
  isRequireAuth: boolean;
}): void => {
  const { routes, authProvider, isRequireAuth } = opts;

  if (isRequireAuth && !authProvider) {
    throw getError({
      message:
        '[ArdorApplication] requireAuth is set, but sign-in is off, so nobody is asked to sign in | Turn sign-in on, or remove requireAuth to make the pages public',
    });
  }

  for (const route of routes) {
    const name = route.path ?? route.id;

    if (!route.access) {
      if (route.auth?.use === true && !authProvider) {
        throw getError({
          message: `[ArdorApplication] The route '${name}' has auth: { use: true }, but sign-in is off, so nobody is asked to sign in | Turn sign-in on, or remove auth from the route to make it public`,
        });
      }

      continue;
    }

    if (!authProvider) {
      throw getError({
        message: `[ArdorApplication] The route '${name}' has access, but sign-in is off, so nobody is asked who may open it | Turn sign-in on, or remove access from the route`,
      });
    }

    if (!('canAccess' in authProvider) || !authProvider.canAccess) {
      throw getError({
        message: `[ArdorApplication] The route '${name}' has access, but no permission provider is bound, so every signed-in user would pass | Bind CoreBindings.PERMISSION_PROVIDER (RolePermissionProvider, or your own), or remove access from the route`,
      });
    }
  }
};

/**
 * The i18n provider is built with the initial locale's eager messages only; when a feature loads
 * that locale lazily, `changeLocale()` to the same locale loads it before react-admin renders. A
 * failed load of a custom i18n provider is thrown from render for an error boundary.
 */
const useFeatureMessagesReady = (opts: {
  features: Array<TFeature>;
  i18nProvider: I18nProvider;
}): boolean => {
  const { features, i18nProvider } = opts;

  const [state, setState] = React.useState<{ isReady: boolean; error?: unknown }>(() => {
    return {
      isReady: !Feature.hasPendingMessages({ features, i18nProvider }),
    };
  });

  React.useEffect(() => {
    if (state.isReady) {
      return () => {};
    }

    let isLive = true;

    Feature.loadMessages({ features, i18nProvider }).then(
      () => {
        if (isLive) {
          setState({ isReady: true });
        }
      },
      (error: unknown) => {
        if (isLive) {
          setState({ isReady: false, error });
        }
      },
    );

    return () => {
      isLive = false;
    };
  }, [features, i18nProvider, state.isReady]);

  if (state.error) {
    throw state.error;
  }

  return state.isReady;
};

/** Who the stored session belongs to: the user id as text, `''` when the session names none, `undefined` without a session. */
const readSessionUser = (opts: { authService: DefaultAuthService }): string | undefined => {
  const { authService } = opts;

  if (!authService.getAuth()?.value) {
    return undefined;
  }

  return String(authService.getUser().userId ?? '');
};

/**
 * The application shell. It resolves the data, auth and i18n providers from `container`, mounts the
 * `resources` and `routes` of the application and of each feature inside react-admin, and wraps it
 * all in `ApplicationContext.Provider` (`container`, `logger`), the Redux provider (only when
 * `reduxStore` is passed) and `Suspense`. While a feature's lazy messages for the current locale
 * load, it renders `suspense` instead of react-admin; a failed load is thrown from render. Remaining
 * props go to react-admin's `CoreAdmin`.
 */
export const ArdorApplication: React.FC<IArdorApplicationProps> = (
  props: IArdorApplicationProps,
) => {
  const {
    container,
    reduxStore,
    suspense,
    logger,
    resources,
    routes,
    features: selected,
    ...reactAdminProps
  } = props;

  // The list the shell passed, else every feature the application bound.
  const features = React.useMemo(() => {
    return selected ?? Feature.read({ container });
  }, [container, selected]);

  // What `useFeatures` reads inside the shell: the list mounted here, not every bound feature.
  const mountedScope = React.useMemo(() => {
    const scope = new Container();
    scope.bind({ key: CoreBindings.FEATURES }).toValue(features);

    return scope;
  }, [features]);

  // The application's own resources and routes, then each feature's it bound in `features()`.
  const mounted = React.useMemo(() => {
    return Feature.mount({ features, resources, routes });
  }, [features, resources, routes]);

  // Resolved once per container: the props below are a new object on every render.
  const providers = React.useMemo(() => {
    return ApplicationProvider.resolve({ container });
  }, [container]);

  // The cache is owned here, so it can be emptied when the session ends by any route (a sign-out
  // button empties it itself; a failed refresh, or code that calls `cleanUp`, does not) and when
  // another user signs in over the first, which also ends the answers of `canAccess` of the first.
  const queryClient = React.useMemo(() => {
    return reactAdminProps.queryClient ?? new QueryClient();
  }, [reactAdminProps.queryClient]);

  React.useEffect(() => {
    const authService = container.get<DefaultAuthService>({
      key: CoreBindings.DEFAULT_AUTH_SERVICE,
      isOptional: true,
    });

    if (!authService) {
      return undefined;
    }

    // `resetQueries`, not `clear`: a page that is open holds its query, and only a reset tells it to drop its data.
    const resetCache = () => {
      queryClient.resetQueries().catch((error: unknown) => {
        LoggerFactory.getLogger(['ArdorApplication']).error(
          '[resetCache] failed | error: %o',
          error,
        );
      });
    };

    // The user the cache belongs to: `undefined` when no session was announced since the last clear.
    let cachedUser = readSessionUser({ authService });

    const stop = authService.subscribe({
      listener: () => {
        const user = readSessionUser({ authService });

        if (user === undefined) {
          // After the redirect to the sign-in page, as react-admin's own sign-out does.
          setTimeout(() => {
            // Not when the next user signed in meanwhile: that sign-in judged the cache itself.
            if (readSessionUser({ authService }) === undefined) {
              resetCache();
              cachedUser = undefined;
            }
          }, 0);

          return;
        }

        if (cachedUser !== undefined && cachedUser !== user) {
          resetCache();
        }

        cachedUser = user;
      },
    });

    return stop;
  }, [container, queryClient]);

  const adminProps = {
    ...providers,
    ...reactAdminProps,
    accessDenied: reactAdminProps.accessDenied ?? AccessDeniedPage,
    queryClient,
  };

  // The provider react-admin gets: a prop of the shell wins over the one the container resolved.
  assertAccessRoutesCanBeChecked({
    routes: mounted.routes,
    authProvider: adminProps.authProvider,
    isRequireAuth: adminProps.requireAuth === true,
  });

  // The one the application passed, else a console logger named after the shell: built once, not per render.
  const applicationLogger = React.useMemo(() => {
    return logger ?? LoggerFactory.getLogger(['ArdorApplication']);
  }, [logger]);

  const isMessagesReady = useFeatureMessagesReady({
    features,
    i18nProvider: providers.i18nProvider,
  });

  const renderRoutes = (opts: { isInLayout: boolean }) => {
    return mounted.routes
      .filter((route) => {
        return (route.layout?.use !== false) === opts.isInLayout;
      })
      .map((route) => {
        return renderRoute({ route, suspense, isRequireAuth: adminProps.requireAuth === true });
      });
  };

  const routesOutsideLayout = renderRoutes({ isInLayout: false });

  const content = (
    <React.Suspense fallback={suspense}>
      {isMessagesReady ? (
        <MountedFeaturesContext.Provider value={mountedScope}>
          <CoreAdmin {...adminProps}>
            {mounted.resources.map((resource) => {
              return (
                <Resource
                  key={resource.name}
                  {...resource}
                  show={guardPage({ resource: resource.name, action: 'show', page: resource.show })}
                  edit={guardPage({ resource: resource.name, action: 'edit', page: resource.edit })}
                />
              );
            })}

            <CustomRoutes>{renderRoutes({ isInLayout: true })}</CustomRoutes>

            {/* react-admin renders a route outside the layout whatever the sign-in status: a public page. */}
            {routesOutsideLayout.length > 0 ? (
              <CustomRoutes noLayout>{routesOutsideLayout}</CustomRoutes>
            ) : null}
          </CoreAdmin>
        </MountedFeaturesContext.Provider>
      ) : (
        suspense
      )}
    </React.Suspense>
  );

  return (
    <ApplicationContext.Provider value={{ container, logger: applicationLogger }}>
      {reduxStore ? <ReduxProvider store={reduxStore}>{content}</ReduxProvider> : content}
    </ApplicationContext.Provider>
  );
};
