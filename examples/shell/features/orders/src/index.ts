import { Features } from '@venizia/ardor';
import { lazy } from 'react';

import {
  OrdersAccess,
  OrdersFeature,
  OrdersMenu,
  OrdersPaths,
  OrdersPermissions,
} from './common/constants';
import { OrdersDataSource } from './datasources/orders.datasource';
import { ordersEnglish } from './messages/en';
import { OrderListPage } from './pages/order-list';
import { OrderShowPage } from './pages/order-show';
import { OrderRepository } from './repositories/order.repository';
import { OrderService } from './services/order.service';

export { OrdersAccess, OrdersPaths, OrdersPermissions } from './common/constants';

export const ordersFeature = Features.define({
  name: OrdersFeature.NAME,
  resources: [{ name: OrdersAccess.RESOURCE, list: OrderListPage, show: OrderShowPage }],
  routes: [
    {
      path: OrdersPaths.SUMMARY,
      Component: lazy(() => {
        return import('./pages/order-summary');
      }),
      access: { resource: OrdersAccess.RESOURCE, action: OrdersAccess.SUMMARY },
    },
  ],
  menu: [
    {
      label: OrdersMenu.LIST,
      to: OrdersPaths.LIST,
      access: { resource: OrdersAccess.RESOURCE, action: OrdersAccess.LIST },
    },
    {
      label: OrdersMenu.SUMMARY,
      to: OrdersPaths.SUMMARY,
      access: { resource: OrdersAccess.RESOURCE, action: OrdersAccess.SUMMARY },
    },
  ],
  messages: {
    en: ordersEnglish,
    vi: () => {
      return import('./messages/vi');
    },
  },
  artifacts: {
    dataSources: [OrdersDataSource],
    repositories: [OrderRepository],
    services: [OrderService],
  },
  permissions: [OrdersPermissions.LIST, OrdersPermissions.SHOW, OrdersPermissions.SUMMARY],
});
