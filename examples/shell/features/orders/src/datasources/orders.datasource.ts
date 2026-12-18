import { CoreBindings, datasource, type IDataProvider, inject } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

import { OrdersFeature } from '../common/constants';

@datasource()
export class OrdersDataSource extends HTTPDataSource {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) dataProvider: IDataProvider,
  ) {
    super({ baseURL: OrdersFeature.API_URL, ...dataProvider.getDataSourceAuth() });
  }
}
