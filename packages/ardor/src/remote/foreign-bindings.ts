import { BindingKeys } from '@venizia/ignis-inversion';

/** The container keys a remote application reads. */
export class ForeignBindings {
  /** Where the UI kit portals render: handed to every dialog, popover and menu of the remote. */
  static readonly PORTAL_CONTAINER = BindingKeys.build<HTMLElement>({
    key: '@app/foreign/portal-container',
  });

  /** The path the host mounts the remote under. */
  static readonly BASE_PATH = BindingKeys.build<string>({ key: '@app/foreign/base-path' });
}
