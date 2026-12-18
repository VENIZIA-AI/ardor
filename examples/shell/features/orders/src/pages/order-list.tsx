import { useTranslate } from '@venizia/ardor';
import { LinkBase, ListBase, useCreatePath, useListContext } from 'ra-core';

import { type IOrder, OrdersAccess } from '../common/constants';

const OrderRows = () => {
  const { data, total } = useListContext<IOrder>();
  const translate = useTranslate();
  const createPath = useCreatePath();

  return (
    <main>
      <h1>
        {translate('orders.list.title')} <small>({total})</small>
      </h1>
      <ul>
        {(data ?? []).map((order) => {
          return (
            <li key={order.id}>
              <LinkBase
                to={createPath({
                  resource: OrdersAccess.RESOURCE,
                  id: order.id,
                  type: OrdersAccess.SHOW,
                })}
              >
                {order.reference}
              </LinkBase>{' '}
              - {order.status} - {order.total}
            </li>
          );
        })}
      </ul>
    </main>
  );
};

export const OrderListPage = () => {
  return (
    <ListBase resource={OrdersAccess.RESOURCE} perPage={10}>
      <OrderRows />
    </ListBase>
  );
};
