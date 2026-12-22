import { BillingContract } from '#src/contract';
import { BillingApp } from '#src/modules/billing/app';
import { BillingApplication } from '#src/modules/billing/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

export default ForeignApplication.fromArdor({
  name: 'billing',
  expose: './application',
  contract: BillingContract,
  createApplication: () => {
    return new BillingApplication();
  },
  render: ForeignReact.render({
    component: ({ basePath, navigation }) => {
      return <BillingApp basePath={basePath} navigation={navigation} />;
    },
  }),
});
