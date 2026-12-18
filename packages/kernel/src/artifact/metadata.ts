/**
 * The IGNIS stereotypes, re-exported name by name so ARDOR's surface changes only on purpose.
 * `CoreBindings` is deliberately absent: IGNIS's disagrees with ARDOR's on `APPLICATION_INSTANCE`.
 */
export {
  component,
  configuration,
  datasource,
  inject,
  injectable,
  model,
  provide,
  repository,
  service,
} from '@venizia/ignis-kernel/metadata';

export {
  ArtifactBindingKey,
  ArtifactNamespaces,
  ArtifactTypes,
  BindingKey,
  BindingNamespaces,
} from '@venizia/ignis-kernel/metadata';

export type {
  IArtifactGroup,
  IArtifactIndex,
  IArtifactMetadata,
  IArtifactRegistrationOptions,
  TBindingNamespace,
  TBindingScope,
} from '@venizia/ignis-kernel/metadata';

// The index `artifacts()` returns and `features()` lists, from the IGNIS root: a type only, so no server code loads.
export type { TArtifactIndexInput } from '@venizia/ignis-kernel';

// The `type` of `@repository`: `REMOTE` for an `HTTPRepository`, which has no model.
export { RepositoryTypes } from '@venizia/ignis-kernel/repository';
export type { TRepositoryType } from '@venizia/ignis-kernel/repository';
