import { TallyApplication } from '#src/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

export default ForeignApplication.from({
  name: 'tally',
  expose: './application',
  contractVersion: InventoryContract.version,
  create: (opts) => {
    return new TallyApplication(opts);
  },
});
