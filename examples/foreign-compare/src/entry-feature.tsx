import { startHost } from '#src/host-core';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import { chargeFeature } from 'foreign-compare-feature';

await startHost({ artifacts: [ArtifactGroup.application({ ignore: ['remote/**'] })], features: [chargeFeature], openPath: '/charges' });
