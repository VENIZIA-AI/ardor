import { startHost } from '#src/host-core';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';

await startHost({
  artifacts: [ArtifactGroup.application({ ignore: ['remote/**'] })],
  remote: {
    path: '/inventory/charge/charges',
    heading: 'Charges (package remote)',
    load: async (contract) => {
      try {
        const mod = await import('foreign-compare-remote');

        return { default: mod.createProvider(contract) };
      } catch (error) {
        // The outlet reports a failed load without its cause: the probe says it.
        console.error('[probe] the package remote failed to load: ' + String(error));
        throw error;
      }
    },
  },
});
