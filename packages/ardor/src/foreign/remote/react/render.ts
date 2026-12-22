import { createElement } from 'react';
import type { ComponentType } from 'react';

import { createRoot } from 'react-dom/client';
import type { IIPCChannel } from '../../ipc/common/types.ts';
import type { IForeignNavigation } from '../../wire/common/types.ts';
import type {
  IForeignApplicationFromArdorOptions,
  IForeignArdorApplication,
} from '../common/types.ts';
import { IPCChannelProvider } from './ipc.hook.ts';

/** What the component of `ForeignReact.render` gets as props. */
export interface IForeignReactProps<A extends IForeignArdorApplication> {
  application: A;
  /** The element portals render into. */
  portalContainer: HTMLElement;
  basePath: string;
  /** The remote's end of the channel to the host, for `ForeignTunnel.open`; absent when the host opens none. */
  ipc?: IIPCChannel;
  /** The route of the shell, for `ForeignNavigation.syncRoute`; absent when the outlet has no `location` and `navigate`. */
  navigation?: IForeignNavigation;
  /** The extra fields the host's outlet passed to the remote. */
  props?: Record<string, unknown>;
}

/** The React side of a remote that is an ARDOR application. */
export class ForeignReact {
  /**
   * The `render` of `ForeignApplication.fromArdor` for a React remote: mounts `component` with `createRoot` inside an
   * `IPCChannelProvider` holding the host's channel (so `IPCChannelHook` works in it), and answers the cleanup that
   * unmounts it. The remote returns nothing itself.
   */
  static render<A extends IForeignArdorApplication>(opts: {
    component: ComponentType<IForeignReactProps<A>>;
  }): IForeignApplicationFromArdorOptions<A>['render'] {
    const { component } = opts;

    return ({ application, container, portalContainer, basePath, ipc, navigation, props }) => {
      const root = createRoot(container);

      root.render(
        createElement(
          IPCChannelProvider,
          { channel: ipc },
          createElement(component, {
            application,
            portalContainer,
            basePath,
            ipc,
            navigation,
            props,
          }),
        ),
      );

      return () => {
        root.unmount();
      };
    };
  }
}
