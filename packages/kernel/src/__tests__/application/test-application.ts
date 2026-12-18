import type { TArtifactIndexInput } from '@venizia/ignis-kernel';

import { AbstractArdorApplication } from '#src/application/abstract';
import { discoveredIndex } from '../support/artifact-registry.ts';

/** The application the kernel tests extend: the kernel binds no default provider, so it adds nothing. It registers only what a test lists. */
export abstract class TestArdorApplication extends AbstractArdorApplication {}

/** A test application that registers every class decorated so far, the way a test file with its own stereotyped classes expects. */
export abstract class DiscoveringTestApplication extends TestArdorApplication {
  override artifacts(): TArtifactIndexInput {
    return discoveredIndex();
  }
}
