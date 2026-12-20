import { startHost } from '#src/mixed-host-core';
import AutoArtifacts from '@venizia/ignis-boot/auto';

await startHost({ artifacts: [AutoArtifacts] });
