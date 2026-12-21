import { StockApplication } from '#src/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

export default ForeignApplication.from({
  name: 'stock',
  expose: './application',
  contract: InventoryContract,
  create: (opts) => {
    return new StockApplication(opts);
  },
});
