import './app.css';

import { InventoryApplication } from '#src/application';
import { Inventory } from '#src/inventory';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { InventoryContract } from 'foreign-host/contract';

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  tunnel: ForeignTunnel.serve(),
  createApplication: () => {
    return new InventoryApplication();
  },
  render: ForeignReact.render({
    component: ({ portalContainer }) => {
      return <Inventory portalContainer={portalContainer} />;
    },
  }),
});
