import AboutPage from '#src/about-page.vue';
import FramedApp from '#src/framed-app.vue';
import LedgerPage from '#src/ledger-page.vue';
import OrdersPage from '#src/orders-page.vue';
import { ForeignFrame, type IForeignFrameRouter } from '@venizia/ardor/remote';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands, InventoryContract } from 'foreign-host/contract';
import { createApp } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';

// The page of an untrusted remote: it runs in the host's iframe and talks to it only through the channel.
const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[framed] The page has no #root element' });
}

const channel = await ForeignFrame.connect({
  contract: InventoryContract,
  tunnel: ForeignTunnel.serve({
    onOpen: ({ channel: tunnel }) => {
      tunnel.bind({
        command: InventoryCommands.PEEK_STOCK,
        schema: InventoryContract.commands.PEEK_STOCK,
        handler: () => {
          return { level: 4 };
        },
      });
    },
  }),
});

channel.bind({
  command: InventoryCommands.COUNT_ITEMS,
  schema: InventoryContract.commands.COUNT_ITEMS,
  handler: () => {
    return { sku: 'LEDGER-1', count: 4 };
  },
});

// In a frame the host owns the address bar: the page keeps its route in memory and tells the host.
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: LedgerPage },
    { path: '/orders', component: OrdersPage },
    { path: '/about', component: AboutPage },
  ],
});

// vue-router names its parts differently from a react-router data router: this adapts the three it needs.
const adapt = (opts: { router: Router }): IForeignFrameRouter => {
  return {
    get state() {
      return { location: { pathname: opts.router.currentRoute.value.path } };
    },
    subscribe: (listener) => {
      // A cancelled, aborted or duplicate navigation also reaches afterEach, with a failure: it left the page where it was.
      return opts.router.afterEach((to, _from, failure) => {
        if (!failure) {
          listener({ location: { pathname: to.path } });
        }
      });
    },
    navigate: (to) => {
      return opts.router.push(to);
    },
  };
};

// The page says READY once it listens, and the host answers with the deep link.
ForeignFrame.syncRoute({ channel, router: adapt({ router }) });

createApp(FramedApp).use(router).mount(root);
