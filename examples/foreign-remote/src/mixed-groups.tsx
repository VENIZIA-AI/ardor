import { startHost } from '#src/mixed-host-core';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';

const HostGroup = ArtifactGroup.define({ folder: 'mixed/host' });

await startHost({ artifacts: [HostGroup] });
