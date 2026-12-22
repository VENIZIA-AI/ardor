import 'reflect-metadata';

import { Application } from '#src/application';
import { router } from '#src/shell/router';
import { ApplicationContext } from '@venizia/ardor';
import { getError } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';

const application = new Application();

await application.start();

const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[main] The page has no #root element' });
}

createRoot(root).render(
  <ApplicationContext.Provider value={{ container: application, logger: null }}>
    <RouterProvider router={router} />
  </ApplicationContext.Provider>,
);
