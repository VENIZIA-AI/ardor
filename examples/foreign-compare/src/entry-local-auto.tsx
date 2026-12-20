import { startHost } from '#src/host-core';
import AutoArtifacts from '@venizia/ignis-boot/auto';

await startHost({
  artifacts: [AutoArtifacts],
  remote: {
    path: '/inventory/charge/charges',
    heading: 'Charges (local remote)',
    load: async (contract) => {
      const mod = await import('#src/remote/index');

      return { default: mod.createProvider(contract) };
    },
  },
});
