import type { Container } from '@venizia/ignis-inversion';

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

/** `?groups` in the address: each application lists its own folder as an artifact group instead of `AutoArtifacts`. */
export const isGroupMode = (): boolean => {
  return new URLSearchParams(window.location.search).has('groups');
};

/** `?router` in the address: the remote makes its own hash router above the admin app and disposes it when it unmounts. */
export const isOwnRouterMode = (): boolean => {
  return new URLSearchParams(window.location.search).has('router');
};
