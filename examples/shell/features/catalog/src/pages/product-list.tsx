import { useTranslate } from '@venizia/ardor';
import { ListBase, useListContext } from 'ra-core';

import { CatalogAccess, type IProduct } from '../common/constants';

const ProductRows = () => {
  const { data, total } = useListContext<IProduct>();
  const translate = useTranslate();

  return (
    <main>
      <h1>{translate('catalog.list.title')}</h1>
      <p>
        {translate('catalog.list.count')}: {total ?? '-'}
      </p>
      <ul>
        {(data ?? []).map((product) => {
          return (
            <li key={product.id}>
              {product.name} - {product.price}
            </li>
          );
        })}
      </ul>
    </main>
  );
};

export const ProductListPage = () => {
  return (
    <ListBase resource={CatalogAccess.RESOURCE} perPage={10}>
      <ProductRows />
    </ListBase>
  );
};
