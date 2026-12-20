import { ForeignFrame } from '@venizia/ardor/remote';
import { InventoryCommands, InventoryContract } from 'foreign-host/contract';

// A page with no origin of its own: the host lists it with isFullyIsolated, so it has no storage.
const say = (opts: { id: string; text: string }): void => {
  const element = document.getElementById(opts.id);

  if (element) {
    element.textContent = opts.text;
  }
};

const attempt = (opts: { run: () => void }): string => {
  try {
    opts.run();

    return 'allowed';
  } catch (error) {
    return error instanceof DOMException ? error.name : 'failed';
  }
};

say({
  id: 'storage',
  text: `localStorage: ${attempt({
    run: () => {
      Reflect.get(globalThis, 'localStorage');
    },
  })}`,
});

say({
  id: 'history',
  text: `pushState: ${attempt({
    run: () => {
      history.pushState(null, '', '/sealed-check');
    },
  })}`,
});

const channel = await ForeignFrame.connect({ contractVersion: InventoryContract.version });

channel.bind({
  command: InventoryCommands.COUNT_ITEMS,
  schema: InventoryContract.commands.COUNT_ITEMS,
  handler: () => {
    return { sku: 'SEALED-1', count: 2 };
  },
});
