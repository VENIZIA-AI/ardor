import {
  CoreBindings,
  DefaultRestDataProvider,
  type IApplicationInfo,
  inject,
  type INetworkResponse,
  type IResponseSchema,
  type IRestDataProviderOptions,
  type IRestRequestOptions,
  NetworkResponseReader,
  RequestBodyEncoder,
} from '@venizia/ardor';

import { TransportBindings, type TTransport } from '#src/transport';

// --- the provider: only `request()` changes. Every react-admin method, `send()`, the filter mapping
// and `value()` come from the base class and end in this one call.
export class IPCDataProvider<
  TResource extends string = string,
> extends DefaultRestDataProvider<TResource> {
  constructor(
    @inject({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
    restDataProviderOptions: IRestDataProviderOptions,
    @inject({ key: CoreBindings.APPLICATION_INFO })
    applicationInfo: IApplicationInfo,
    @inject({ key: TransportBindings.TRANSPORT })
    protected transport: TTransport,
  ) {
    super(restDataProviderOptions, applicationInfo);
  }

  protected override request<TResult>(
    opts: IRestRequestOptions<TResource> & { schema: IResponseSchema<TResult> },
  ): Promise<INetworkResponse<TResult>>;
  protected override request(
    opts: IRestRequestOptions<TResource> & { schema?: IResponseSchema },
  ): Promise<INetworkResponse>;
  protected override request(
    opts: IRestRequestOptions<TResource> & { schema?: IResponseSchema },
  ): Promise<INetworkResponse> {
    const { schema, resource, paths = [resource], query, payload } = opts;

    // This override replaces the base method, so it runs the base's check of the removed names.
    RequestBodyEncoder.assertPayload({ options: opts, owner: this.constructor.name });

    const answered = this.transport({ command: paths.join('/'), query, data: payload?.data });

    if (!schema) {
      return answered;
    }

    return answered.then((response) => {
      return NetworkResponseReader.checkData({ response, schema });
    });
  }
}
