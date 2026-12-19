import { ForeignApplication } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

import { CounterApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'counter',
  expose: './application',
  contractVersion: InventoryContract.version,
  create: (opts) => {
    return new CounterApplication(opts);
  },
});
