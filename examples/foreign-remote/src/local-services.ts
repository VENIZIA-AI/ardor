import { service } from '@venizia/ardor';
import type { Container } from '@venizia/ignis-inversion';

@service()
export class LocalHostMarker {}

@service()
export class LocalChargeMarker {}

/** Whether the container holds a binding for the class: the probe of which artifacts each application registered. */
export const isBoundIn = (opts: { container: Container; target: new () => object }): boolean => {
  const { container, target } = opts;

  try {
    const key = container.getMetadataRegistry().getBindingKey({ target });

    return key !== undefined && container.get({ key, isOptional: true }) !== undefined;
  } catch {
    return false;
  }
};
