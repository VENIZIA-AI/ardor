import { type ReactElement, useEffect, useState } from 'react';

import { ForeignNavigation, type IForeignNavigation } from '@venizia/ardor/remote';
import { createMemoryRouter, type RouteObject, RouterProvider } from 'react-router-dom';

/**
 * The router of a module: a memory router, because only the shell writes the address bar, kept on the shell's route by
 * `ForeignNavigation.syncRoute`. Its basename is `basePath`, so the module's own links and paths start at `/`.
 */
export const ModuleRouter = (props: {
  basePath: string;
  navigation?: IForeignNavigation;
  routes: RouteObject[];
}): ReactElement => {
  const { basePath, navigation, routes } = props;
  const [router] = useState(() => {
    const basename = basePath.replace(/\/$/, '');

    return createMemoryRouter(routes, {
      basename,
      initialEntries: [`${basename}${navigation?.path ?? '/'}`],
    });
  });

  useEffect(() => {
    const stop = navigation && ForeignNavigation.syncRoute({ navigation, router });

    return () => {
      stop?.();
      router.dispose();
    };
  }, [router, navigation]);

  return <RouterProvider router={router} />;
};
