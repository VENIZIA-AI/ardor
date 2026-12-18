import { CoreBindings, datasource, type IDataProvider, inject } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

import { CatalogFeature } from '../common/constants';

@datasource()
export class CatalogDataSource extends HTTPDataSource {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) dataProvider: IDataProvider,
  ) {
    super({ baseURL: CatalogFeature.API_URL, ...dataProvider.getDataSourceAuth() });
  }
}
