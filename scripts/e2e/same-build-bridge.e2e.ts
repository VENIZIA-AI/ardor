/**
 * SPIKE: react-admin (ra-core) inside a same-build module, under the bridge shape `SAME_BUILD_SHAPE` (A or B). One test per
 * point: it renders, a form with `warnWhenUnsavedChanges` blocks, and a list filter in `?filter` survives Back.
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
const ENGINE = E2EEngine.NAME;
const SHAPE = process.env.SAME_BUILD_SHAPE ?? 'B';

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

const open = async (route: string): Promise<void> => {
  await page.goto('about:blank');
  await page.goto(`${SAME_BUILD_URL}?shape=${SHAPE}#${route}`);
};

const heading = (name: string) => {
  return page.getByRole('heading', { name, exact: true });
};

describe(`react-admin in a same-build module in ${ENGINE}, shape ${SHAPE}`, () => {
  test(
    'react-admin renders in the module, redirects to its first list and the shell follows',
    async () => {
      await open('/merchant/m-1/admin');
      await heading('Items').waitFor();
      await page.waitForURL((url) => {
        return url.hash === '#/merchant/m-1/admin/items';
      });
      await page.getByText('Shell route: /merchant/m-1/admin/items', { exact: true }).waitFor();
      await page.getByText('Showing 3 items', { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    'a form with warnWhenUnsavedChanges asks before a link of the module leaves it, and leaves when the user agrees',
    async () => {
      await open('/merchant/m-1/admin/items/1');
      await heading('Edit item').waitFor();
      await page.getByLabel('Name').fill('Changed');

      const asked = page.waitForEvent('dialog');

      await page.getByRole('link', { name: 'Back to the item list' }).click();
      const dialog = await asked;

      await dialog.dismiss();
      await heading('Edit item').waitFor();
      expect(hash()).toBe('/merchant/m-1/admin/items/1');
      expect(await page.getByLabel('Name').inputValue()).toBe('Changed');

      const askedAgain = page.waitForEvent('dialog');

      await page.getByRole('link', { name: 'Back to the item list' }).click();
      const second = await askedAgain;

      await second.accept();
      await heading('Items').waitFor();
      expect(hash()).toBe('/merchant/m-1/admin/items');
    },
    TEST_TIMEOUT,
  );

  test(
    'a list filter is in the address bar and survives an item and Back',
    async () => {
      await open('/merchant/m-1/admin/items');
      await page.getByText('Showing 3 items', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Filter red items' }).click();
      await page.getByText('Showing 2 items', { exact: true }).waitFor();
      await page.waitForURL((url) => {
        return url.hash.startsWith('#/merchant/m-1/admin/items?') && url.hash.includes('filter=');
      });

      const filtered = hash();

      await page.getByRole('link', { name: 'Rose' }).click();
      await heading('Edit item').waitFor();

      await page.goBack();
      await heading('Items').waitFor();
      await page.getByText('Showing 2 items', { exact: true }).waitFor();
      expect(hash()).toBe(filtered);
    },
    TEST_TIMEOUT,
  );
});
