import 'reflect-metadata';

import { ArdorApplication } from '@venizia/ardor';
import { createRoot } from 'react-dom/client';
import { ListBase } from 'ra-core';

import { Application } from '#src/application';
import { LoginPage } from '#src/pages/login';
import { ProductList } from '#src/pages/product-list';

const application = new Application();

// `resource.list` is what react-admin renders for `/products`; `ListBase` runs the data provider.
const ProductsPage = () => {
  return (
    <ListBase resource="products" perPage={10}>
      <ProductList />
    </ListBase>
  );
};

await application.start();

createRoot(document.getElementById('root')!).render(
  <ArdorApplication
    container={application}
    suspense={<p>Loading</p>}
    loginPage={LoginPage}
    resources={[{ name: 'products', list: ProductsPage }]}
  />,
);
