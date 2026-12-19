import { ArdorApplication } from '@venizia/ardor';
import { ForeignFrame } from '@venizia/ardor/remote';
import { getError } from '@venizia/ignis-inversion';
import { InventoryContract } from 'foreign-host/contract';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';

import { FramedAdminApplication } from '#src/admin-application';

const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[admin-framed] The page has no #root element' });
}

const OrderList = () => {
  return (
    <>
      <h1>Orders (framed ARDOR admin)</h1>
      <Link to="/orders/1/show">Order 1</Link>
    </>
  );
};

const OrderShow = () => {
  return (
    <>
      <h1>Order 1 (framed ARDOR admin)</h1>
      <Link to="/orders">Back to the orders</Link>
    </>
  );
};

const application = new FramedAdminApplication();

await application.start();

const channel = await ForeignFrame.connect({ contractVersion: InventoryContract.version });

// A router of its own, above the shell: react-admin does not make one when it finds one, and it is a memory router
// because the host owns the address bar.
const router = createMemoryRouter([
  {
    path: '*',
    element: (
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        resources={[{ name: 'orders', list: OrderList, show: OrderShow }]}
      />
    ),
  },
]);

ForeignFrame.syncRoute({ channel, router });

createRoot(root).render(<RouterProvider router={router} />);
