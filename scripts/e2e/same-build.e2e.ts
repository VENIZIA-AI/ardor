/**
 * Drives the same-build form of the foreign examples in one browser engine: a shell with a hash router (the router
 * react-admin builds) shows two ARDOR modules that are part of the shell's own bundle (`load: () => import(...)`). Each
 * module has a memory router of its own, with the `basePath` of its outlet as the basename, kept on the shell's route by
 * `ForeignNavigation.syncRoute`.
 *
 * Every case is a test of its own, so one run says which of them hold. Each test asserts what a user expects, so a
 * broken behaviour is a red test and never a test written to pass on it. After every navigation the screen is checked in
 * full: the address bar, the shell's own text, the module's text, and how many times the module has been mounted
 * (a hidden remount shows as a higher number). All facets of a screen are waited for together and reported together.
 * Every test also ends with no page error and no unhandled rejection. Waits are on a visible condition, never a pause.
 *
 * Needs `make build-all` first. The shell is served by `vite dev` on :5179.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-same-build   (default: the installed Google Chrome)
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { SAME_BUILD_DIR, SAME_BUILD_URL, SERVER_TIMEOUT } = E2EServers;
const TEST_TIMEOUT = 60_000;
const STEP_TIMEOUT = 5000;
/** Back lands before the shell's render in most rounds, not in all, so one round proves little. */
const BACK_ROUNDS = 20;
const ENGINE = E2EEngine.NAME;

let pageErrors: string[] = [];
const notices: string[] = [];
const warnings: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let server: Awaited<ReturnType<typeof E2EServers.start>> | undefined;

beforeAll(async () => {
  // A short folder: Chrome puts a unix socket under its profile and aborts past 107 characters.
  profileDir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'ardor-e2e-'));
  const launched = await E2EEngine.launch({ profileDir });
  browser = launched;
  const opened = await launched.newPage();
  page = opened;
  page.setDefaultTimeout(STEP_TIMEOUT);
  // An unhandled rejection is not always a `pageerror`: report it as a console error too.
  await page.addInitScript(() => {
    window.addEventListener('unhandledrejection', (event) => {
      console.error(`unhandledrejection: ${String(event.reason)}`);
    });
  });
  page.on('pageerror', (error) => {
    pageErrors.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    const text = message.text();

    if (text.includes('did not register')) {
      notices.push(`${message.type()}: ${text}`);

      return;
    }

    if (message.type() === 'error') {
      pageErrors.push(`console.error: ${text}`);
    }

    if (message.type() === 'warning') {
      warnings.push(text);
    }
  });
  const started = await E2EServers.start({ cwd: SAME_BUILD_DIR, args: [], url: SAME_BUILD_URL });
  server = started;
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stop({ server });
  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

beforeEach(() => {
  pageErrors = [];
});

// Every test: nothing uncaught, no console error, no unhandled rejection.
afterEach(() => {
  expect(pageErrors).toEqual([]);
});

/** The hash of the address bar, without the `#`. */
const hash = (): string => {
  return new URL(page.url()).hash.slice(1);
};

/** The history entry the page is on, as the browser numbers them. */
const entryIndex = async (): Promise<number> => {
  const index = await page.evaluate(() => {
    return globalThis.navigation?.currentEntry?.index;
  });

  return index ?? -1;
};

/** Opens the shell on a hash route in a fresh document, so the state of an earlier test is gone. */
const open = async (route: string): Promise<void> => {
  await page.goto('about:blank');
  await page.goto(`${SAME_BUILD_URL}#${route}`);
};

interface IScreen {
  /** The route: the address bar's hash and the shell's own view of its route. */
  route: string;
  /** The module that must be shown, its heading and how many times it has been mounted; none for a screen of the shell. */
  module?: { name: 'inventory' | 'billing' | 'admin'; heading: string; mounts: number };
  /** The heading of a screen of the shell (when no module is shown). */
  shellHeading?: string;
}

/**
 * Checks a whole screen: the address bar, the shell's text, the module's text and its mount count. Every facet is waited
 * for on a visible condition and all the problems are reported together, so a stale shell is not hidden by a
 * module that is right.
 */
const expectScreen = async (opts: { label: string; screen: IScreen }): Promise<void> => {
  const { screen } = opts;
  const merchant = /^\/merchant\/([^/]+)/.exec(screen.route)?.[1] ?? '';
  const facets: Array<{ name: string; wait: Promise<unknown> }> = [
    {
      name: `the address bar shows #${screen.route}`,
      wait: page.waitForURL((url) => url.hash === `#${screen.route}`, { timeout: STEP_TIMEOUT }),
    },
    {
      name: `the shell shows "Shell route: ${screen.route}"`,
      wait: page.getByText(`Shell route: ${screen.route}`, { exact: true }).waitFor(),
    },
    {
      name: `the shell shows "Merchant: ${merchant}"`,
      wait: page.getByText(`Merchant: ${merchant}`, { exact: true }).waitFor(),
    },
  ];

  if (screen.module) {
    const { name, heading, mounts } = screen.module;

    facets.push(
      {
        name: `the ${name} module shows the heading "${heading}"`,
        wait: page.getByRole('heading', { name: heading, exact: true }).waitFor(),
      },
      {
        name: `the ${name} module has been mounted ${mounts} time(s)`,
        wait: page.getByText(`Mount ${mounts} of ${name}`, { exact: true }).waitFor(),
      },
      {
        name: 'only that module is shown',
        wait: page
          .locator(`[data-module]:not([data-module="${name}"])`)
          .waitFor({ state: 'detached' }),
      },
    );
  } else {
    facets.push(
      {
        name: `the shell shows the heading "${screen.shellHeading ?? ''}"`,
        wait: page.getByRole('heading', { name: screen.shellHeading ?? '', exact: true }).waitFor(),
      },
      {
        name: 'no module is shown',
        wait: page.locator('[data-module]').waitFor({ state: 'detached' }),
      },
    );
  }

  const settled = await Promise.allSettled(
    facets.map((facet) => {
      return facet.wait;
    }),
  );
  const problems = facets
    .filter((_, index) => {
      return settled[index]?.status === 'rejected';
    })
    .map((facet) => {
      return facet.name.startsWith('the address bar')
        ? `${facet.name} (it shows #${hash()})`
        : facet.name;
    });

  expect(problems, `${opts.label}: what the user does not see`).toEqual([]);
};

const ADMIN_LIST: IScreen = {
  route: '/merchant/m-1/admin/items',
  module: { name: 'admin', heading: 'Items', mounts: 1 },
};

const adminItem = (opts: { id: number }): IScreen => {
  return {
    route: `/merchant/m-1/admin/items/${opts.id}`,
    module: { name: 'admin', heading: 'Edit item', mounts: 1 },
  };
};

describe(`same-build modules under a hash shell in ${ENGINE}`, () => {
  test(
    'a deep link opens a route inside a module',
    async () => {
      await open('/merchant/m-1/inventory/items/3');

      await expectScreen({
        label: 'deep link',
        screen: {
          route: '/merchant/m-1/inventory/items/3',
          module: { name: 'inventory', heading: 'Inventory item 3', mounts: 1 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'a reload on a module route opens the same route',
    async () => {
      const route = '/merchant/m-1/billing/invoices/7';
      const screen: IScreen = {
        route,
        module: { name: 'billing', heading: 'Billing invoice 7', mounts: 1 },
      };

      await open(route);
      await expectScreen({ label: 'before the reload', screen });
      await page.reload();
      await expectScreen({ label: 'after the reload', screen });
    },
    TEST_TIMEOUT,
  );

  test(
    'a link inside a module moves the module, the address bar and the shell, and does not mount the module again',
    async () => {
      await open('/merchant/m-1/inventory');
      await expectScreen({
        label: 'start',
        screen: {
          route: '/merchant/m-1/inventory',
          module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
        },
      });

      await page.getByRole('link', { name: 'Open item 3' }).click();

      await expectScreen({
        label: 'after the link',
        screen: {
          route: '/merchant/m-1/inventory/items/3',
          module: { name: 'inventory', heading: 'Inventory item 3', mounts: 1 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'Back and Forward move through the routes of a module, step by step',
    async () => {
      const list: IScreen = {
        route: '/merchant/m-1/inventory',
        module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
      };
      const item: IScreen = {
        route: '/merchant/m-1/inventory/items/3',
        module: { name: 'inventory', heading: 'Inventory item 3', mounts: 1 },
      };

      await open(list.route);
      await expectScreen({ label: 'list', screen: list });
      await page.getByRole('link', { name: 'Open item 3' }).click();
      await expectScreen({ label: 'item', screen: item });
      await page.getByRole('link', { name: 'Back to the inventory list' }).click();
      await expectScreen({ label: 'list again', screen: list });

      await page.goBack();
      await expectScreen({ label: 'Back to the item', screen: item });
      await page.goBack();
      await expectScreen({ label: 'Back to the list', screen: list });
      await page.goForward();
      await expectScreen({ label: 'Forward to the item', screen: item });
      await page.goForward();
      await expectScreen({ label: 'Forward to the list', screen: list });
    },
    TEST_TIMEOUT,
  );

  test(
    'Back right after a link of a module, before the shell shows the move, leaves the module on the first screen',
    async () => {
      const list: IScreen = {
        route: '/merchant/m-1/inventory',
        module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
      };

      await open(list.route);
      await expectScreen({ label: 'list', screen: list });

      for (let round = 1; round <= BACK_ROUNDS; round += 1) {
        const box = await page.getByRole('link', { name: 'Open item 3' }).boundingBox();

        if (!box) {
          throw new Error(`round ${round}: the link has no place on the page`);
        }

        // The mouse and not `click()`, which waits for the navigation: Back has to come before the shell renders it.
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.evaluate(() => {
          history.back();
        });

        await expectScreen({ label: `round ${round}`, screen: list });
      }

      await page.getByRole('link', { name: 'Open item 3' }).click();
      await expectScreen({
        label: 'a link after the rounds',
        screen: {
          route: '/merchant/m-1/inventory/items/3',
          module: { name: 'inventory', heading: 'Inventory item 3', mounts: 1 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'Back and Forward cross a shell route and a module route, step by step',
    async () => {
      const list: IScreen = {
        route: '/merchant/m-1/inventory',
        module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
      };
      const listAgain: IScreen = {
        route: list.route,
        module: { name: 'inventory', heading: 'Inventory list', mounts: 2 },
      };
      const settings: IScreen = { route: '/merchant/m-1/settings', shellHeading: 'Shell settings' };

      await open(list.route);
      await expectScreen({ label: 'list', screen: list });
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      await expectScreen({ label: 'settings', screen: settings });

      // The module left the page with the shell route, so Back mounts it again: the count says so.
      await page.goBack();
      await expectScreen({ label: 'Back to the list', screen: listAgain });
      await page.goForward();
      await expectScreen({ label: 'Forward to the settings', screen: settings });
    },
    TEST_TIMEOUT,
  );

  test(
    'a module opens a route of the shell with shell.navigate',
    async () => {
      await open('/merchant/m-1/inventory');
      await expectScreen({
        label: 'start',
        screen: {
          route: '/merchant/m-1/inventory',
          module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
        },
      });

      await page.getByRole('button', { name: 'Open the shell settings' }).click();

      await expectScreen({
        label: 'after shell.navigate',
        screen: { route: '/merchant/m-1/settings', shellHeading: 'Shell settings' },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'a module opens a route of another module with shell.navigate, and Back returns',
    async () => {
      const list: IScreen = {
        route: '/merchant/m-1/inventory',
        module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
      };

      await open(list.route);
      await expectScreen({ label: 'start', screen: list });
      await page.getByRole('button', { name: 'Open billing invoice 7 through the shell' }).click();

      await expectScreen({
        label: 'after shell.navigate',
        screen: {
          route: '/merchant/m-1/billing/invoices/7',
          module: { name: 'billing', heading: 'Billing invoice 7', mounts: 1 },
        },
      });

      await page.goBack();
      await expectScreen({
        label: 'Back to the inventory',
        screen: {
          route: list.route,
          module: { name: 'inventory', heading: 'Inventory list', mounts: 2 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'a link of the shell into the module that is already shown opens that route in the module, without a remount',
    async () => {
      await open('/merchant/m-1/inventory');
      await expectScreen({
        label: 'start',
        screen: {
          route: '/merchant/m-1/inventory',
          module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
        },
      });

      await page.getByRole('link', { name: 'Shell link to inventory item 9' }).click();

      await expectScreen({
        label: 'after the shell link',
        screen: {
          route: '/merchant/m-1/inventory/items/9',
          module: { name: 'inventory', heading: 'Inventory item 9', mounts: 1 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'a link of the shell to a page the module redirects to the page it is on: the shell comes back to it',
    async () => {
      const list: IScreen = {
        route: '/merchant/m-1/inventory',
        module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
      };

      await open(list.route);
      await expectScreen({ label: 'the list', screen: list });
      const before = await page.evaluate(() => {
        return globalThis.navigation.entries().length;
      });

      await page.getByRole('link', { name: 'Shell link to the inventory home' }).click();
      // The list is on screen before and after: the new entry shows that the link did open the other path.
      await page.waitForFunction((count) => {
        return globalThis.navigation.entries().length === count + 1;
      }, before);
      await expectScreen({ label: 'after the redirect', screen: list });

      await page.getByRole('link', { name: 'Open item 3' }).click();
      await expectScreen({
        label: 'the module still moves the shell',
        screen: {
          route: '/merchant/m-1/inventory/items/3',
          module: { name: 'inventory', heading: 'Inventory item 3', mounts: 1 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'switching the merchant mounts the module again under the new basePath, and the module keeps working there',
    async () => {
      await open('/merchant/m-1/inventory/items/3');
      await expectScreen({
        label: 'merchant m-1',
        screen: {
          route: '/merchant/m-1/inventory/items/3',
          module: { name: 'inventory', heading: 'Inventory item 3', mounts: 1 },
        },
      });

      await page.getByRole('link', { name: 'Switch to merchant m-2' }).click();
      await expectScreen({
        label: 'merchant m-2',
        screen: {
          route: '/merchant/m-2/inventory/items/3',
          module: { name: 'inventory', heading: 'Inventory item 3', mounts: 2 },
        },
      });

      // The new router has the new basename: its own link stays under merchant m-2.
      await page.getByRole('link', { name: 'Back to the inventory list' }).click();
      await expectScreen({
        label: 'a link of the new mount',
        screen: {
          route: '/merchant/m-2/inventory',
          module: { name: 'inventory', heading: 'Inventory list', mounts: 2 },
        },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'the shell asks a module over its channel, and a module answers only its own commands',
    async () => {
      await open('/merchant/m-1/inventory');
      await expectScreen({
        label: 'start',
        screen: {
          route: '/merchant/m-1/inventory',
          module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
        },
      });

      await page.getByRole('button', { name: 'Ask the inventory module to count' }).click();
      await page.getByText('Answer: count 3', { exact: true }).waitFor();

      await page
        .getByRole('button', { name: 'Ask the inventory module for the billing count' })
        .click();
      await page.getByText(/^Answer: error .*(command_unknown|501|nknown)/).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    'ArdorApplication runs in a module: its first redirect replaces, and a list filter is in the address bar and survives Back',
    async () => {
      await open('/merchant/m-1/settings');
      await expectScreen({
        label: 'settings',
        screen: { route: '/merchant/m-1/settings', shellHeading: 'Shell settings' },
      });
      const start = await entryIndex();

      await page.getByRole('link', { name: 'Admin', exact: true }).click();
      await expectScreen({ label: 'the first list', screen: ADMIN_LIST });
      const listed = await entryIndex();
      expect(listed).toBe(start + 1);

      await page.getByRole('button', { name: 'Filter red items' }).click();
      await page.getByText('Showing 2 items', { exact: true }).waitFor();
      await page.waitForURL((url) => {
        return url.hash.startsWith(`#${ADMIN_LIST.route}?`) && url.hash.includes('filter=');
      });
      const filtered = hash();

      await page.getByRole('link', { name: 'Rose' }).click();
      await expectScreen({ label: 'an item', screen: adminItem({ id: 3 }) });
      await page.goBack();
      await page.getByRole('heading', { name: 'Items', exact: true }).waitFor();
      await page.getByText('Showing 2 items', { exact: true }).waitFor();
      expect(hash()).toBe(filtered);
      await page.getByText('Mount 1 of admin', { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test.each([
    { move: 'a link of the module', isLeaving: false },
    { move: 'a link of the module', isLeaving: true },
    { move: 'a link of the shell', isLeaving: false },
    { move: 'a link of the shell', isLeaving: true },
    { move: 'Back', isLeaving: false },
    { move: 'Back', isLeaving: true },
  ])(
    'an unsaved form of ArdorApplication asks on $move (leaving: $isLeaving), and the history gets no extra entry',
    async ({ move, isLeaving }) => {
      const item = adminItem({ id: 1 });

      await open(ADMIN_LIST.route);
      await expectScreen({ label: 'list', screen: ADMIN_LIST });
      await page.getByRole('link', { name: 'Apple' }).click();
      await expectScreen({ label: 'item', screen: item });
      await page.getByLabel('Name').fill('Changed');
      const start = await entryIndex();

      const go = {
        'a link of the module': {
          run: () => {
            return page.getByRole('link', { name: 'Back to the item list' }).click();
          },
          leaves: { screen: ADMIN_LIST, step: 1, back: item },
        },
        'a link of the shell': {
          run: () => {
            return page.getByRole('link', { name: 'Shell link to admin item 2' }).click();
          },
          leaves: { screen: adminItem({ id: 2 }), step: 1, back: item },
        },
        Back: {
          run: () => {
            return page.goBack();
          },
          leaves: { screen: ADMIN_LIST, step: -1, back: undefined },
        },
      }[move];

      if (!go) {
        throw new Error(`no such move: ${move}`);
      }

      // The move ends only once the dialog is answered: the dialog blocks the page.
      const asked = page.waitForEvent('dialog');
      const moved = go.run();
      const dialog = await asked;

      await (isLeaving ? dialog.accept() : dialog.dismiss());
      await moved;

      await expectScreen({
        label: 'after the answer',
        screen: isLeaving ? go.leaves.screen : item,
      });
      const ended = await entryIndex();
      expect(ended).toBe(isLeaving ? start + go.leaves.step : start);

      if (!isLeaving) {
        const kept = await page.getByLabel('Name').inputValue();
        expect(kept).toBe('Changed');

        // Saved, so the next Back does not ask: it shows the page before the form.
        await page.getByRole('button', { name: 'Save' }).click();
        await page.getByText('Saved items: 1', { exact: true }).waitFor();
      }

      const back = isLeaving ? go.leaves.back : ADMIN_LIST;

      if (back) {
        await page.goBack();
        await expectScreen({ label: 'the page Back shows', screen: back });
        const returned = await entryIndex();
        expect(returned).toBe(ended - 1);
      }
    },
    TEST_TIMEOUT,
  );

  test(
    'the shell asks a module with unsaved changes before it leaves it, and both stay where they are',
    async () => {
      const list: IScreen = {
        route: '/merchant/m-1/inventory',
        module: { name: 'inventory', heading: 'Inventory list', mounts: 1 },
      };

      await open(list.route);
      await expectScreen({ label: 'list', screen: list });
      await page.getByLabel('Unsaved draft').check();
      const start = await entryIndex();

      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      await page.getByText('Answer: the module has unsaved changes', { exact: true }).waitFor();
      await expectScreen({ label: 'refused', screen: list });
      const refused = await entryIndex();
      expect(refused).toBe(start);

      await page.getByLabel('Unsaved draft').uncheck();
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      await expectScreen({
        label: 'left',
        screen: { route: '/merchant/m-1/settings', shellHeading: 'Shell settings' },
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'the notice about decorated classes of other applications breaks nothing',
    () => {
      console.info(
        `[same-build e2e] ${notices.length} "did not register" notice(s)${notices.length > 0 ? `: ${notices[0]}` : ''}; ${warnings.length} other console warning(s)${warnings.length > 0 ? `: ${warnings.slice(0, 3).join(' | ')}` : ''}`,
      );

      expect(pageErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});
