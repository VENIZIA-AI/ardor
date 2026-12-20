import { startHost } from '#src/host-core';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import { createProvider } from 'foreign-compare-remote';

await startHost({
  artifacts: [ArtifactGroup.application({ ignore: ['remote/**'] })],
  remote: {
    path: '/inventory/charge/charges',
    heading: 'Charges (package remote)',
    load: async (contract) => {
      return { default: createProvider(contract) };
    },
  },
});
