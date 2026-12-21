import './app.css';

import { InventoryApplication } from '#src/application';
import { Inventory } from '#src/inventory';
import { ForeignApplication } from '@venizia/ardor/remote';
import { IPCChannelProvider } from '@venizia/ardor/remote/react';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { InventoryContract } from 'foreign-host/contract';
import { createRoot } from 'react-dom/client';

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  tunnel: ForeignTunnel.serve(),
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
