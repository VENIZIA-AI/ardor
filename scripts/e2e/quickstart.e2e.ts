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

import type { Subprocess } from 'bun';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Browser, Page } from 'playwright-core';

import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { ROOT, HOST_URL, SERVER_TIMEOUT } = E2EServers;
const APP_DIR = join(ROOT, 'examples', '5-mins-qs');
const API_URL = 'http://127.0.0.1:3100/api/ready';
const PREVIEW_URL = 'http://localhost:4173/';
const TEST_TIMEOUT = 60_000;
const PAGE_SIZE = 10;
const TOTAL = 27;
const EXPENSIVE = 11;

const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let api: Subprocess | undefined;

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
    if (message.type() === 'error') {
      pageErrors.push(message.text());
    }
  });
  E2EServers.build({ cwd: APP_DIR, label: 'Quickstart app' });
  api = Bun.spawn(['bun', 'run', 'api/server.ts'], { cwd: APP_DIR, stdout: 'ignore', stderr: 'inherit' });
  await E2EServers.waitUntil({
    label: API_URL,
    server: api,
    check: async () => {
      // Any answer, the 401 included, means the stub API listens.
      const response = await fetch(API_URL).catch(() => {
        return undefined;
      });

      return response !== undefined;
    },
  });
  await E2EServers.start({ cwd: APP_DIR, args: ['preview', '--port', '4173', '--strictPort'], url: PREVIEW_URL });
  await E2EServers.start({ cwd: APP_DIR, args: [], url: HOST_URL });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  api?.kill();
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
        expect(await page.getByTestId('total').textContent()).toBe(`(${TOTAL} total)`);
        expect(await page.getByTestId('products').locator('li').count()).toBe(PAGE_SIZE);
        await page.getByText(String(EXPENSIVE), { exact: true }).waitFor();
        expect(await page.getByTestId('expensive').textContent()).toBe(String(EXPENSIVE));
        expect(pageErrors).toEqual([]);

        await page.getByRole('button', { name: 'Log out' }).click();
        await page.getByRole('heading', { name: 'Sign in' }).waitFor();
      },
      TEST_TIMEOUT,
    );
  });
}
