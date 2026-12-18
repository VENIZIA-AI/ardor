import { ForeignApplication } from '@venizia/ardor/remote';

import { TallyApplication } from '#src/application';

export default ForeignApplication.from({
  name: 'tally',
  expose: './application',
  contractVersion: '1',
  create: (opts) => {
    return new TallyApplication(opts);
  },
});
