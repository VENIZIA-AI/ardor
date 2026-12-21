import { useEffect, useMemo, useRef } from 'react';

import type { INavigation } from '#src/bridge/navigation';
import { useLocation, useNavigate } from 'react-router-dom';

/** SPIKE, shell side: the shell's router location as a `navigation` for one module under `basePath`. The object is stable for a `basePath`. */
export const useShellNavigation = (opts: { basePath: string }): INavigation => {
  const { basePath } = opts;
  const location = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  const listeners = useRef(new Set<(path: string) => void>());
  const full = `${location.pathname}${location.search}`;
  const relative = full.startsWith(basePath) ? full.slice(basePath.length) || '/' : '/';
  const pathRef = useRef(relative);

  navigateRef.current = navigate;
  pathRef.current = relative;

  useEffect(() => {
    for (const listener of listeners.current) {
      listener(pathRef.current);
    }
  }, [full]);

  return useMemo(() => {
    return {
      get path() {
        return pathRef.current;
      },
      subscribe(fn) {
        listeners.current.add(fn);

        return () => {
          listeners.current.delete(fn);
        };
      },
      navigate({ path, isReplace }) {
        return navigateRef.current(`${basePath}${path === '/' ? '' : path}`, {
          replace: isReplace,
        });
      },
    };
  }, [basePath]);
};
