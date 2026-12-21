import { type ReactElement, type ReactNode, useEffect, useMemo, useState } from 'react';

import type { INavigation } from '#src/bridge/navigation';
import { createPath, Router, type To } from 'react-router-dom';

/**
 * SPIKE, shape A: a declarative router whose location comes from the host. A push or a replace of the module goes to the
 * host, which writes the address bar and sends the new path back.
 */
export const BridgeRouter = (props: {
  navigation: INavigation;
  basePath: string;
  children: ReactNode;
}): ReactElement => {
  const { navigation, basePath, children } = props;
  const [path, setPath] = useState(navigation.path);

  useEffect(() => {
    setPath(navigation.path);

    return navigation.subscribe(setPath);
  }, [navigation]);

  const navigator = useMemo(() => {
    const relative = (to: To): string => {
      const full = typeof to === 'string' ? to : createPath(to);

      return full.startsWith(basePath) ? full.slice(basePath.length) || '/' : full;
    };

    return {
      createHref: (to: To) => {
        return `#${typeof to === 'string' ? to : createPath(to)}`;
      },
      go: (delta: number) => {
        window.history.go(delta);
      },
      push: (to: To) => {
        navigation.navigate({ path: relative(to) });
      },
      replace: (to: To) => {
        navigation.navigate({ path: relative(to), isReplace: true });
      },
    };
  }, [navigation, basePath]);

  return (
    <Router basename={basePath} location={`${basePath}${path}`} navigator={navigator}>
      {children}
    </Router>
  );
};
