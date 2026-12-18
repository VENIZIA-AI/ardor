import { ForeignApplication } from '@venizia/ardor/remote';

import { StockApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'stock',
  expose: './application',
  contractVersion: '1',
  create: (opts) => {
    return new StockApplication(opts);
  },
});
