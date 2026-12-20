import { CounterApplication } from '#src/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

export default ForeignApplication.from({
  name: 'counter',
  expose: './application',
  contractVersion: InventoryContract.version,
  create: (opts) => {
    return new CounterApplication(opts);
  },
});
