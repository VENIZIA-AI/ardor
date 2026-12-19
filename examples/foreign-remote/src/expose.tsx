import './app.css';

import { ForeignApplication } from '@venizia/ardor/remote';
import { IPCChannelProvider } from '@venizia/ardor/remote/react';
import { InventoryContract } from 'foreign-host/contract';
import { createRoot } from 'react-dom/client';

import { InventoryApplication } from '#src/application';
import { Inventory } from '#src/inventory';

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contractVersion: InventoryContract.version,
  createApplication: () => {
    return new InventoryApplication();
  },
  render: ({ container, portalContainer, ipc }) => {
    const root = createRoot(container);

    root.render(
      <IPCChannelProvider channel={ipc}>
        <Inventory portalContainer={portalContainer} />
      </IPCChannelProvider>,
    );

    return () => {
      root.unmount();
    };
  },
});
