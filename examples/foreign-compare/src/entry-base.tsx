import { startHost } from '#src/host-core';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';

await startHost({ artifacts: [ArtifactGroup.application({ ignore: ['remote/**'] })] });
