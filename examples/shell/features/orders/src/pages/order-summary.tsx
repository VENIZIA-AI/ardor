import { useService, useTranslate } from '@venizia/ardor';
import { useQuery } from '@tanstack/react-query';

import { OrderService } from '../services/order.service';

const OrderSummaryPage = () => {
  const orders = useService({ target: OrderService });
  const translate = useTranslate();
  const { data: summary, isError } = useQuery({
    queryKey: ['orders', 'summary'],
    queryFn: () => {
      return orders.summarize();
    },
  });

  return (
    <main>
      <h1>{translate('orders.summary.title')}</h1>
      {isError ? <p role="alert">{translate('ra.notification.http_error')}</p> : undefined}
      <p>
        {translate('orders.summary.open')}: {summary?.open ?? '-'}
      </p>
      <p>
        {translate('orders.summary.shipped')}: {summary?.shipped ?? '-'}
      </p>
    </main>
  );
};

export default OrderSummaryPage;
