import { ForeignApplication } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

import { TallyApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'tally',
  expose: './application',
  contractVersion: InventoryContract.version,
  create: (opts) => {
    return new TallyApplication(opts);
  },
});
