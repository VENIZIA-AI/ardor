import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { IPCServerKeys } from '../../ipc/common/keys.ts';
import type { IIPCChannel } from '../../ipc/common/types.ts';
import { IPCContract } from '../../ipc/contracts/contract.ts';
import type { IIPCServer } from '../../ipc/server/server.ts';
import { ForeignCommands, ForeignErrorCodes } from '../../wire/common/constants/index.ts';
import type {
  IForeignMountOptions,
  IForeignProvider,
  TForeignProvider,
} from '../../wire/common/types.ts';
import { ForeignWire } from '../../wire/wire.ts';
import { ForeignStatuses } from '../common/constants/index.ts';
import type {
  IForeignApplication,
  IForeignApplicationFromArdorOptions,
  IForeignApplicationFromOptions,
  IForeignApplicationOptions,
  IForeignArdorApplication,
  IForeignDoMountOptions,
  TForeignStatus,
} from '../common/types.ts';
import { ForeignStylesheets } from '../stylesheet/stylesheet.ts';
import type { IForeignStylesheets } from '../stylesheet/stylesheet.ts';

/**
 * The base of a remote application. `mount` attaches the stylesheets, then calls `doMount` with the
 * elements they made; `unmount` calls `doUnmount`, then detaches. A failed `doMount` leaves the
 * application `IDLE` and rethrows.
 */
export abstract class AbstractForeignApplication implements IForeignApplication {
  private readonly stylesheets: IForeignStylesheets;
  private currentStatus: TForeignStatus = ForeignStatuses.IDLE;
  private currentIPC: IIPCChannel | undefined;

  constructor(opts: IForeignApplicationOptions) {
    this.stylesheets = new ForeignStylesheets(opts);
  }

  /** Where the application stands: `IDLE`, `MOUNTING`, `MOUNTED` or `DETACHING`. */
  get status(): TForeignStatus {
    return this.currentStatus;
  }

  /** The remote's end of the channel to the host, while mounted; absent when the host opens none. */
  protected get ipc(): IIPCChannel | undefined {
    return this.currentIPC;
  }

  /** Renders the application; rejects with `409` unless the status is `IDLE`. */
  async mount(opts: IForeignMountOptions): Promise<void> {
    if (this.currentStatus !== ForeignStatuses.IDLE) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        messageCode: ForeignErrorCodes.APPLICATION_BUSY,
        message: `[ForeignApplication] cannot mount while ${this.currentStatus} | unmount first`,
      });
    }

    this.currentStatus = ForeignStatuses.MOUNTING;
    this.currentIPC = opts.ipc;

    try {
      const attachment = await this.stylesheets.attach({ container: opts.container });

      await this.doMount({ ...opts, ...attachment });
    } catch (error) {
      this.stylesheets.detach();
      this.currentIPC = undefined;
      this.currentStatus = ForeignStatuses.IDLE;
      throw error;
    }

    this.currentStatus = ForeignStatuses.MOUNTED;
  }

  /** Removes the application; rejects with `409` unless the status is `MOUNTED`. */
  async unmount(): Promise<void> {
    if (this.currentStatus !== ForeignStatuses.MOUNTED) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        messageCode: ForeignErrorCodes.APPLICATION_NOT_MOUNTED,
        message: `[ForeignApplication] cannot unmount while ${this.currentStatus} | mount first`,
      });
    }

    this.currentStatus = ForeignStatuses.DETACHING;

    try {
      await this.doUnmount();
    } finally {
      this.stylesheets.detach();
      this.currentIPC = undefined;
      this.currentStatus = ForeignStatuses.IDLE;
    }
  }

  /** Renders into `mountElement`; portals go to `portalContainer`. */
  protected abstract doMount(opts: IForeignDoMountOptions): Promise<void>;

  /** Removes what `doMount` rendered. */
  protected abstract doUnmount(): Promise<void>;
}

interface IForeignArdorApplicationOptions<
  A extends IForeignArdorApplication,
> extends IForeignApplicationOptions {
  source: IForeignApplicationFromArdorOptions<A>;
  /** The IPC server of each mounted application, by the channel to the shell: a tunnel is served by it. */
  servers: WeakMap<IIPCChannel, IIPCServer>;
}

class ForeignArdorApplication<
  A extends IForeignArdorApplication,
> extends AbstractForeignApplication {
  private readonly source: IForeignApplicationFromArdorOptions<A>;
  private readonly servers: WeakMap<IIPCChannel, IIPCServer>;
  private application: A | undefined;
  private cleanup: (() => unknown) | undefined;

  constructor(opts: IForeignArdorApplicationOptions<A>) {
    super({ name: opts.name, expose: opts.expose });
    this.source = opts.source;
    this.servers = opts.servers;
  }

  protected async doMount(opts: IForeignDoMountOptions): Promise<void> {
    const application = this.source.createApplication();

    await application.start();

    try {
      if (opts.ipc) {
        const server = application.get?.({ key: IPCServerKeys.SERVER, isOptional: true });

        if (server) {
          server.serve({ channel: opts.ipc });
          this.servers.set(opts.ipc, server);
        }
      }

      const cleanup = await this.source.render({
        application,
        container: opts.mountElement,
        portalContainer: opts.portalContainer,
        basePath: opts.basePath,
        ipc: opts.ipc,
        navigation: opts.navigation,
        props: opts.props,
      });

      this.cleanup = cleanup;
    } catch (error) {
      await application.stop?.();
      throw error;
    }

    this.application = application;
  }

  protected async doUnmount(): Promise<void> {
    const { application, cleanup } = this;

    this.application = undefined;
    this.cleanup = undefined;

    try {
      await cleanup?.();
    } finally {
      await application?.stop?.();
    }
  }
}

/** Makes the provider a remote exposes. */
export class ForeignApplication {
  /** A provider that keeps one application for each container the host renders into. */
  static from(opts: IForeignApplicationFromOptions): TForeignProvider {
    const { name, expose, contract, canLeave, create, tunnel } = opts;
    const described = contract ? IPCContract.describe({ contract }) : undefined;

    return (): IForeignProvider => {
      const applications = new WeakMap<
        HTMLElement,
        { application: IForeignApplication; mounting: Promise<void>; stop?: () => void }
      >();

      return {
        contract: described,
        render: async (renderOptions) => {
          const mount = ForeignWire.toMount(renderOptions);

          if (canLeave) {
            mount.ipc?.handle({
              command: ForeignCommands.CHECK_LEAVE,
              handler: async () => {
                const result = await canLeave();

                return { isAllowed: result };
              },
            });
          }

          if (applications.has(mount.container)) {
            throw getError({
              statusCode: HTTP.ResultCodes.RS_4.Conflict,
              messageCode: ForeignErrorCodes.CONTAINER_TAKEN,
              message: `[ForeignApplication] "${name}" is already rendered in this container | destroy it first`,
            });
          }

          const application = create({ name, expose });
          const mounting = application.mount(mount);
          const entry: {
            application: IForeignApplication;
            mounting: Promise<void>;
            stop?: () => void;
          } = {
            application,
            mounting,
          };

          applications.set(mount.container, entry);

          try {
            await mounting;
          } catch (error) {
            applications.delete(mount.container);
            throw error;
          }

          // Offered only once the application started: a tunnel asked for sooner is refused, never half served.
          entry.stop =
            contract && mount.ipc ? tunnel?.({ channel: mount.ipc, contract }) : undefined;
        },
        destroy: async (destroyOptions) => {
          const entry = applications.get(destroyOptions.dom);

          if (!entry) {
            return;
          }

          const outcome = entry.mounting.then(
            () => {
              return true;
            },
            () => {
              return false;
            },
          );
          const isMounted = await outcome;

          if (!isMounted || applications.get(destroyOptions.dom) !== entry) {
            return;
          }

          applications.delete(destroyOptions.dom);
          entry.stop?.();
          await entry.application.unmount();
        },
      };
    };
  }

  /** A provider for a remote that is an ARDOR application: starts it, renders, and calls its `stop()` on destroy when it has one. */
  static fromArdor<A extends IForeignArdorApplication>(
    opts: IForeignApplicationFromArdorOptions<A>,
  ): TForeignProvider {
    const { name, expose, contract, canLeave, tunnel } = opts;
    const servers = new WeakMap<IIPCChannel, IIPCServer>();

    return ForeignApplication.from({
      name,
      expose,
      contract,
      canLeave,
      tunnel:
        tunnel &&
        ((served) => {
          return tunnel({
            ...served,
            onOpen: ({ channel, shell }) => {
              servers.get(shell)?.serve({ channel });
            },
          });
        }),
      create: (created) => {
        return new ForeignArdorApplication({ ...created, source: opts, servers });
      },
    });
  }
}
