/**
 * Drives the Quickstart example (examples/5-mins-qs) in one browser engine: the stub API runs on :3100, and the app is
 * opened first from `vite dev` (:5173), then from `vite build` + `vite preview` (:4173). In each mode the test signs in
 * with the example's own account, and checks the rows of the product list, the total, the count of expensive
 * products and that the console holds no error.
 *
 * Needs `make build-all` first: the example resolves the packages through dist.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-quickstart   (default: the installed Google Chrome)
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Browser, Page } from 'playwright-core';

import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { ROOT, HOST_URL, SERVER_TIMEOUT } = E2EServers;
const APP_DIR = join(ROOT, 'examples', '5-mins-qs');
// The stub API answers 401 to every request without its token: that is its "up".
const API_URL = 'http://127.0.0.1:3100/api/products';
const PREVIEW_URL = 'http://localhost:4173/';
const TEST_TIMEOUT = 60_000;
const PAGE_SIZE = 10;
const TOTAL = 27;
const EXPENSIVE = 11;

const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;

beforeAll(async () => {
  profileDir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'ardor-e2e-'));
  const launched = await E2EEngine.launch({ profileDir });
  browser = launched;
  const opened = await launched.newPage();
  page = opened;
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (message) => {
    // A failed request names its URL, which the message text alone does not.
    if (message.type() === 'error') {
      pageErrors.push(`${message.text()} | ${message.location().url}`);
    }
  });
  E2EServers.build({ cwd: APP_DIR, label: 'Quickstart app' });
  await E2EServers.start({
    cwd: APP_DIR,
    args: [],
    url: API_URL,
    accepts: [401],
    command: ['bun', 'run', 'api/server.ts'],
  });
  await E2EServers.start({
    cwd: APP_DIR,
    args: ['preview', '--port', '4173', '--strictPort'],
    url: PREVIEW_URL,
  });
  await E2EServers.start({
    cwd: APP_DIR,
    args: ['--port', '5173', '--strictPort'],
    url: HOST_URL,
  });
  // The first load of `vite dev` optimizes dependencies and may reload the page: it is not counted.
  await page.goto(HOST_URL);
  await page.getByRole('heading', { name: 'Sign in' }).waitFor();
  pageErrors.length = 0;
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

for (const mode of [
  { name: 'vite dev', url: HOST_URL },
  { name: 'vite preview of the production build', url: PREVIEW_URL },
]) {
  describe(`the Quickstart app from ${mode.name}`, () => {
    test(
      'signs in and lists the products without a console error',
      async () => {
        await page.goto(mode.url);
        await page.getByRole('heading', { name: 'Sign in' }).waitFor();
        await page.getByRole('button', { name: 'Sign in' }).click();

        await page.getByTestId('total').waitFor();
        await page
          .getByTestId('expensive')
          .filter({ hasText: new RegExp(`^${EXPENSIVE}$`) })
          .waitFor();

        const total = await page.getByTestId('total').textContent();
        const rows = page.getByTestId('products').locator('li');
        const rowCount = await rows.count();
        const firstRow = await rows.first().textContent();

        expect(total).toBe(`(${TOTAL} total)`);
        expect(rowCount).toBe(PAGE_SIZE);
        expect(firstRow).toBe('Product 01 - 1000');
        expect(pageErrors).toEqual([]);

        await page.getByRole('button', { name: 'Log out' }).click();
        await page.getByRole('heading', { name: 'Sign in' }).waitFor();
        // ra-core clears its cache while the list is still mounted, so the list asks once without a token, and
        // ra-core prints that rejection in development only: the message is not counted here.
        pageErrors.length = 0;

        await page.getByRole('button', { name: 'Sign in' }).click();
        await page.getByTestId('total').waitFor();

        const totalAgain = await rows.count();
        const textAgain = await page.getByTestId('total').textContent();

        expect(totalAgain).toBe(PAGE_SIZE);
        expect(textAgain).toBe(`(${TOTAL} total)`);
      },
      TEST_TIMEOUT,
    );
  });
}
