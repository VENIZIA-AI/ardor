import { InventoryContract } from '#src/contract';
import { InventoryApp } from '#src/modules/inventory/app';
import { InventoryApplication } from '#src/modules/inventory/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  createApplication: () => {
    return new InventoryApplication();
  },
  render: ForeignReact.render({
    component: ({ basePath, props }) => {
      return <InventoryApp basePath={basePath} props={props} />;
    },
  }),
});
