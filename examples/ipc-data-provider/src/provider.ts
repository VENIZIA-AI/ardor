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
import { HTTPHeader } from '@venizia/ignis-helpers/core';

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
    const {
      schema,
      resource,
      type,
      method,
      paths = [resource],
      query,
      payload,
      extra,
      headers,
      requestCountData,
      signal,
    } = opts;

    // This override replaces the base method, so it runs the base's check of the removed names.
    RequestBodyEncoder.assertPayload({ options: opts, owner: this.constructor.name });

    // Still from the base: headers and body built from the options and the application info.
    const props = this.networkService.getRequestProps({
      resource,
      payload,
      extra,
      requestCountData,
      restDataProviderOptions: this.restDataProviderOptions,
      applicationInfo: this.applicationInfo,
    });

    const answered = this.transport({
      type,
      method,
      paths,
      query,
      headers: headers
        ? Object.fromEntries(
            HTTPHeader.merge({ layers: [new Headers(props.headers), new Headers(headers)] }),
          )
        : props.headers,
      body: props.body,
      signal,
    });

    if (!schema) {
      return answered;
    }

    return answered.then((response) => {
      return NetworkResponseReader.checkData({ response, schema });
    });
  }
}
