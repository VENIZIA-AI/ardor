import { startHost } from '#src/host-core';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';

await startHost({
  artifacts: [ArtifactGroup.application({ ignore: ['remote/**'] })],
  remote: {
    path: '/inventory/charge/charges',
    heading: 'Charges (local remote)',
    load: async (contract) => {
      const mod = await import('#src/remote/index');

      return { default: mod.createProvider(contract) };
    },
  },
});
