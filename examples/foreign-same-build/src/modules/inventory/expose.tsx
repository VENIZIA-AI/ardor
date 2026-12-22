import { InventoryContract } from '#src/contract';
import { InventoryApp } from '#src/modules/inventory/app';
import { InventoryApplication } from '#src/modules/inventory/application';
import { Draft } from '#src/modules/inventory/draft';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  contract: InventoryContract,
  canLeave: () => {
    return !Draft.isDirty;
  },
  createApplication: () => {
    // A new mount starts with no draft.
    Draft.isDirty = false;

    return new InventoryApplication();
  },
  render: ForeignReact.render({
    component: ({ basePath, navigation }) => {
      return <InventoryApp basePath={basePath} navigation={navigation} />;
    },
  }),
});
