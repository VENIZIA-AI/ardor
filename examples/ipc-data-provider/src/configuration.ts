import 'reflect-metadata';

import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
  type TAuthProviderOptions,
} from '@venizia/ardor';

import { memoryTransport, TransportBindings, type TTransport } from '#src/transport';

// Listed by `AutoArtifacts`, never referenced by name: start() binds its @provide methods. It lives
// apart from the entry because the scan imports it, and the entry starts the application.
@configuration()
export class IPCConfiguration {
  // The base class still needs its options; the URL is never used by the IPC send.
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: 'ipc://local', noAuth: { regex: /./ } };
  }

  @provide({ key: TransportBindings.TRANSPORT })
  transport(): TTransport {
    return memoryTransport;
  }

  // No react-admin shell here: nothing signs in through an auth provider.
  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: false };
  }
}
