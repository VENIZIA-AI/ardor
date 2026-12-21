import { About, FramedLayout, Orders } from '#src/framed-pages';
import { Notes } from '#src/notes';
import { ForeignFrame } from '@venizia/ardor/remote';
import { IPCChannelProvider } from '@venizia/ardor/remote/react';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands, InventoryContract } from 'foreign-host/contract';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

// The page of an untrusted remote: it runs in the host's iframe and talks to it only through the channel.
const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[framed] The page has no #root element' });
}

const channel = await ForeignFrame.connect({
  contract: InventoryContract,
  tunnel: ForeignTunnel.serve({
    onOpen: ({ channel: tunnel }) => {
      tunnel.bind({
        command: InventoryCommands.PEEK_STOCK,
        schema: InventoryContract.commands.PEEK_STOCK,
        handler: () => {
          return { level: 7 };
        },
      });
    },
  }),
});

channel.bind({
  command: InventoryCommands.COUNT_ITEMS,
  schema: InventoryContract.commands.COUNT_ITEMS,
  handler: () => {
    return { sku: 'NOTE-1', count: 7 };
  },
});

const routes = [
  {
    path: '/',
    element: <FramedLayout />,
    children: [
      { index: true, element: <Notes channel={channel} /> },
      { path: 'orders', element: <Orders /> },
      { path: 'about', element: <About /> },
    ],
  },
];

// In a frame the host owns the address bar: the page keeps its route in memory and tells the host.
const router = createMemoryRouter(routes);

ForeignFrame.syncRoute({ channel, router });

createRoot(root).render(
  <IPCChannelProvider channel={channel}>
    <RouterProvider router={router} />
  </IPCChannelProvider>,
);
