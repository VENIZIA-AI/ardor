import { repository, RepositoryTypes } from '@venizia/ardor';
import { HTTPRepository } from '@venizia/ardor/repository';

import { APIDataSource } from '#src/datasources/api.datasource';

export interface IProduct {
  id: number;
  name: string;
  price: number;
}

// One class per resource, in the IGNIS filter vocabulary. `@repository` injects the datasource, and
// `count` reads the total from `Content-Range`.
@repository({ type: RepositoryTypes.REMOTE, dataSource: APIDataSource })
export class ProductRepository extends HTTPRepository<IProduct> {
  constructor(dataSource: APIDataSource) {
    super({ dataSource, resource: 'products' });
  }

  countExpensive(opts: { minimumPrice: number }) {
    return this.count({ where: { price: { gte: opts.minimumPrice } } });
  }
}
