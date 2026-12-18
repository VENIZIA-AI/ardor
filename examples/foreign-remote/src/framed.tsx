import { ForeignFrame, IPCChannelProvider } from '@venizia/ardor/remote';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands } from 'foreign-host/contract';
import { createRoot } from 'react-dom/client';

import { Notes } from '#src/notes';

// The page of an untrusted remote: it runs in the host's iframe and talks to it only through the channel.
const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[framed] The page has no #root element' });
}

const channel = await ForeignFrame.connect({ contractVersion: '1' });

channel.handle({
  command: InventoryCommands.COUNT_ITEMS,
  handler: () => {
    return { sku: 'NOTE-1', count: 7 };
  },
});

createRoot(root).render(
  <IPCChannelProvider channel={channel}>
    <Notes />
  </IPCChannelProvider>,
);
