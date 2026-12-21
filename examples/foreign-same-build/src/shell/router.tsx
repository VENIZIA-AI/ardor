import { ModulePage, SettingsPage, ShellLayout } from '#src/shell/pages';
import { createHashRouter, matchPath, Navigate } from 'react-router-dom';

/** The shell owns the address bar: a hash router, like react-admin's. A module is mounted under `/merchant/<id>/<module>`. */
export const router = createHashRouter([
  { path: '/', element: <Navigate to="/merchant/m-1/inventory" replace /> },
  {
    path: '/merchant/:merchantId',
    element: <ShellLayout />,
    children: [
      { path: 'inventory/*', element: <ModulePage remote="inventory" /> },
      { path: 'billing/*', element: <ModulePage remote="billing" /> },
      { path: 'admin/*', element: <ModulePage remote="admin" /> },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
]);

/** The merchant of the shell's current route. */
export const currentMerchant = (): string => {
  const match = matchPath('/merchant/:merchantId/*', router.state.location.pathname);

  return match?.params.merchantId ?? '';
};
