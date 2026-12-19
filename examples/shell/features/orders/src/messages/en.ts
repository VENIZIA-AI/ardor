import type { TFullPaths } from '@venizia/ardor';

export const ordersEnglish = {
  orders: {
    menu: { list: 'Orders', summary: 'Order summary' },
    list: { title: 'Orders' },
    summary: { title: 'Order summary', open: 'Open', shipped: 'Shipped' },
  },
};

declare module '@venizia/ardor' {
  interface IUseTranslateKeysOverrides extends Record<TFullPaths<typeof ordersEnglish>, true> {}
}
