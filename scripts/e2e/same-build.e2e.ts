/**
 * Drives the same-build form of the foreign examples in one browser engine: a shell with a hash router (the router
 * react-admin builds) shows two ARDOR modules that are part of the shell's own bundle (`load: () => import(...)`). Each
 * module has a hash router of its own on the same hash, with the `basePath` of its outlet as the basename.
 *
 * Every case is a test of its own, so one run says which of them hold.
 *
 * Needs `make build-all` first. The shell is served by `vite dev` on :5179.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-same-build   (default: the installed Google Chrome)
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { SAME_BUILD_DIR, SAME_BUILD_URL, SERVER_TIMEOUT } = E2EServers;
const TEST_TIMEOUT = 60_000;
const STEP_TIMEOUT = 10_000;
const ENGINE = E2EEngine.NAME;

const pageErrors: string[] = [];
const notices: string[] = [];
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
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (message) => {
    const text = message.text();

    if (text.includes('did not register')) {
      notices.push(`${message.type()}: ${text}`);

      return;
    }

    if (message.type() === 'error') {
      pageErrors.push(text);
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

/** The hash of the address bar, without the `#`. */
const hash = (): string => {
  return new URL(page.url()).hash.slice(1);
};

/** Opens the shell on a hash route in a fresh document, so the state of an earlier test is gone. */
const open = async (route: string): Promise<void> => {
  await page.goto('about:blank');
  await page.goto(`${SAME_BUILD_URL}#${route}`);
};

const heading = (name: string) => {
  return page.getByRole('heading', { name, exact: true });
};

const shellRoute = (route: string) => {
  return page.getByText(`Shell route: ${route}`, { exact: true });
};

const mountOf = async (module: string): Promise<number> => {
  const text = await page.getByText(new RegExp(`^Mount \\d+ of ${module}$`)).textContent();

  return Number(/\d+/.exec(text ?? '')?.[0]);
};

describe(`same-build modules under a hash shell in ${ENGINE}`, () => {
  test(
    'a deep link opens a route inside a module',
    async () => {
      await open('/merchant/m-1/inventory/items/3');
      await heading('Inventory item 3').waitFor();

      expect(hash()).toBe('/merchant/m-1/inventory/items/3');
    },
    TEST_TIMEOUT,
  );

  test(
    'a reload on a module route opens the same route',
    async () => {
      await open('/merchant/m-1/billing/invoices/7');
      await heading('Billing invoice 7').waitFor();
      await page.reload();
      await heading('Billing invoice 7').waitFor();

      expect(hash()).toBe('/merchant/m-1/billing/invoices/7');
    },
    TEST_TIMEOUT,
  );

  test(
    'a link inside a module moves the module and the address bar, and does not mount the module again',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      const before = await mountOf('inventory');

      await page.getByRole('link', { name: 'Open item 3' }).click();
      await heading('Inventory item 3').waitFor();

      expect(hash()).toBe('/merchant/m-1/inventory/items/3');
      const mounted = await mountOf('inventory');

      expect(mounted).toBe(before);
    },
    TEST_TIMEOUT,
  );

  test(
    "the shell's own route follows a link inside a module",
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      await page.getByRole('link', { name: 'Open item 3' }).click();
      await heading('Inventory item 3').waitFor();

      await shellRoute('/merchant/m-1/inventory/items/3').waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    'Back and Forward move through the routes of a module',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      await page.getByRole('link', { name: 'Open item 3' }).click();
      await heading('Inventory item 3').waitFor();
      await page.getByRole('link', { name: 'Back to the inventory list' }).click();
      await heading('Inventory list').waitFor();

      await page.goBack();
      await heading('Inventory item 3').waitFor();
      expect(hash()).toBe('/merchant/m-1/inventory/items/3');

      await page.goBack();
      await heading('Inventory list').waitFor();
      expect(hash()).toBe('/merchant/m-1/inventory');

      await page.goForward();
      await heading('Inventory item 3').waitFor();
      expect(hash()).toBe('/merchant/m-1/inventory/items/3');
    },
    TEST_TIMEOUT,
  );

  test(
    'Back and Forward cross a shell route and a module route',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      await heading('Shell settings').waitFor();

      await page.goBack();
      await heading('Inventory list').waitFor();
      expect(hash()).toBe('/merchant/m-1/inventory');

      await page.goForward();
      await heading('Shell settings').waitFor();
      expect(hash()).toBe('/merchant/m-1/settings');
    },
    TEST_TIMEOUT,
  );

  test(
    'a module opens a route of the shell with shell.navigate',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      await page.getByRole('button', { name: 'Open the shell settings' }).click();
      await heading('Shell settings').waitFor();

      expect(hash()).toBe('/merchant/m-1/settings');
    },
    TEST_TIMEOUT,
  );

  test(
    'a module opens a route of another module with shell.navigate',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      await page.getByRole('button', { name: 'Open billing invoice 7 through the shell' }).click();
      await heading('Billing invoice 7').waitFor();

      expect(hash()).toBe('/merchant/m-1/billing/invoices/7');

      await page.goBack();
      await heading('Inventory list').waitFor();
      expect(hash()).toBe('/merchant/m-1/inventory');
    },
    TEST_TIMEOUT,
  );

  test(
    'a link of the shell into the module that is already shown opens that route in the module',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();
      const before = await mountOf('inventory');

      await page.getByRole('link', { name: 'Shell link to inventory item 9' }).click();
      await heading('Inventory item 9').waitFor();

      expect(hash()).toBe('/merchant/m-1/inventory/items/9');
      const mounted = await mountOf('inventory');

      expect(mounted).toBe(before);
    },
    TEST_TIMEOUT,
  );

  test(
    'switching the merchant mounts the module again under the new basePath',
    async () => {
      await open('/merchant/m-1/inventory/items/3');
      await heading('Inventory item 3').waitFor();
      const mounted = await mountOf('inventory');

      expect(mounted).toBe(1);

      await page.getByRole('link', { name: 'Switch to merchant m-2' }).click();
      await page.getByText('Merchant: m-2', { exact: true }).waitFor();
      await heading('Inventory item 3').waitFor();

      expect(hash()).toBe('/merchant/m-2/inventory/items/3');
      const remounted = await mountOf('inventory');

      expect(remounted).toBe(2);

      await page.getByRole('link', { name: 'Back to the inventory list' }).click();
      await heading('Inventory list').waitFor();
      expect(hash()).toBe('/merchant/m-2/inventory');
    },
    TEST_TIMEOUT,
  );

  test(
    'the shell asks a module over its channel, and a module answers only its own commands',
    async () => {
      await open('/merchant/m-1/inventory');
      await heading('Inventory list').waitFor();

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
    'the notice about decorated classes of other applications breaks nothing',
    () => {
      console.info(
        `[same-build e2e] ${notices.length} "did not register" notice(s)${notices.length > 0 ? `: ${notices[0]}` : ''}`,
      );

      expect(pageErrors).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});
