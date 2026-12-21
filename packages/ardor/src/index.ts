// ARDOR - one entry point over the framework packages.
// An application imports from `@venizia/ardor`; a consumer that needs only one layer installs that
// package directly.

/**
 * Every ARDOR hook under one name: `Ardor.useRepository(...)` is the same function as
 * `useRepository`. Call a member by its name; do not index with a computed key (`Ardor[name]`), which
 * keeps every hook in a bundle.
 *
 * @example
 * ```tsx
 * import { Ardor, repository } from '@venizia/ardor';
 *
 * @repository()
 * class OrdersRepository {
 *   count() { return 3; }
 * }
 *
 * export const Orders = () => {
 *   const orders = Ardor.useRepository({ target: OrdersRepository });
 *   const container = Ardor.useApplicationContainer();
 *   return <span>{orders.count()} {container.isBound({ key: 'repositories.OrdersRepository' }) ? 'bound' : 'missing'}</span>;
 * };
 * ```
 */
export * as Ardor from './namespace/index.ts';
export * from '@venizia/ardor-kernel';
export * from '@venizia/ardor-react';
export * from '@venizia/ardor-admin';
export {
  controller,
  ControllerTransports,
  type IIPCControllerMetadata,
} from '@venizia/ignis-kernel/metadata';
export {
  ForeignComponent,
  ForeignHostProvider,
  type IForeignComponentOptions,
  type IForeignHostProviderProps,
} from './foreign/component/index.ts';
export {
  BaseIPCGrantProvider,
  type IIPCCommandDescription,
  type IIPCContractDescription,
  type IIPCEventDescription,
  type IIPCGrantProvider,
  type IIPCGrantQuery,
  type IIPCGrantRule,
  type IIPCServer,
  type IIPCServerDescription,
  IPCGrantRules,
  type TIPCJSONSchema,
} from './foreign/ipc/index.ts';
export {
  BaseIPCController,
  type IIPCComponentOptions,
  IPCBindingKeys,
  IPCComponent,
} from './foreign/controller/index.ts';
