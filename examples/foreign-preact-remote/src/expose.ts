import { ForeignApplication } from '@venizia/ardor/remote';

import { CounterApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'counter',
  expose: './application',
  contractVersion: '1',
  create: (opts) => {
    return new CounterApplication(opts);
  },
});
