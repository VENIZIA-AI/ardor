import { ForeignApplication } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

import { StockApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'stock',
  expose: './application',
  contractVersion: InventoryContract.version,
  create: (opts) => {
    return new StockApplication(opts);
  },
});
