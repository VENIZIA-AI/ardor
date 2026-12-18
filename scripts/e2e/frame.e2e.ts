/**
 * Drives the framed apps of the foreign examples (the React app and the Vue app) in one browser engine: the page inside the iframe keeps its
 * route in memory, the host owns the address bar and the Back and Forward buttons, a flood of routes cannot break
 * the history, and a reloaded frame opens the page the address bar shows.
 *
 * Needs `make build-all` first. The remotes are built and served by `vite preview` (:5174, :5175), the host by `vite dev`.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-frame   (default: the installed Google Chrome)
 * Env:   E2E_ENGINE  the engine to drive; firefox and webkit need `playwright-core install` of that browser first
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Browser, Page } from 'playwright-core';

import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { HOST_DIR, REMOTE_DIR, VUE_DIR, HOST_URL, MANIFEST_URL, VUE_MANIFEST_URL, SERVER_TIMEOUT } =
  E2EServers;
const TEST_TIMEOUT = 60_000;
const FLOOD = 90;
const ENGINE = E2EEngine.NAME;

const APPS = [
  {
    name: 'React',
    title: 'notes',
    show: 'Show the framed remote',
    base: '/notes',
    home: 'Notes (framed ARDOR remote)',
    orders: 'Orders (framed page)',
    about: 'About (framed page)',
  },
  {
    name: 'Vue',
    title: 'ledger',
    show: 'Show the Vue frame',
    base: '/ledger',
    home: 'Ledger (framed Vue app)',
    orders: 'Orders (framed Vue page)',
    about: 'About (framed Vue page)',
  },
];

const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;

beforeAll(async () => {
  // A short folder: Chrome puts a unix socket under its profile and aborts past 107 characters.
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
  E2EServers.build({ cwd: REMOTE_DIR, label: 'remote' });
  E2EServers.build({ cwd: VUE_DIR, label: 'Vue remote' });
  await E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: MANIFEST_URL });
  await E2EServers.start({ cwd: VUE_DIR, args: ['preview'], url: VUE_MANIFEST_URL });
  await E2EServers.start({ cwd: HOST_DIR, args: [], url: HOST_URL });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

for (const app of APPS) {
  describe(`a framed ${app.name} app in ${ENGINE}`, () => {
    test(
      'the host owns Back and Forward, survives a flood and opens a deep link',
      async () => {
        const inFrame = page.frameLocator(`iframe[title="${app.title}"]`);

        const path = (): string => {
          return new URL(page.url()).pathname;
        };

        await page.goto(HOST_URL);
        await page.getByRole('button', { name: app.show }).click();
        await inFrame.getByRole('heading', { name: app.home }).waitFor();
        expect(path()).toBe(app.base);

        await inFrame.getByRole('link', { name: 'Orders' }).click();
        await inFrame.getByRole('heading', { name: app.orders }).waitFor();
        await page.waitForURL(`**${app.base}/orders`);
        // A second entry is written at most every 500 ms: the frame's next route would only replace this one.
        await Bun.sleep(600);
        await inFrame.getByRole('link', { name: 'About' }).click();
        await inFrame.getByRole('heading', { name: app.about }).waitFor();
        await page.waitForURL(`**${app.base}/about`);

        await page.goBack();
        await inFrame.getByRole('heading', { name: app.orders }).waitFor();
        expect(path()).toBe(`${app.base}/orders`);

        await page.goBack();
        await inFrame.getByRole('heading', { name: app.home }).waitFor();
        expect(path()).toBe(app.base);

        await page.goForward();
        await inFrame.getByRole('heading', { name: app.orders }).waitFor();
        expect(path()).toBe(`${app.base}/orders`);

        const frame = page.frames().find((candidate) => {
          return candidate.url().endsWith('/framed.html');
        });

        if (!frame) {
          throw new Error('[e2e] the framed page is not among the frames');
        }

        const lengthBefore = await page.evaluate(() => {
          return history.length;
        });

        await frame.evaluate((count) => {
          const links = ['Orders', 'About'].map((name) => {
            return [...document.querySelectorAll('a')].find((link) => {
              return link.textContent === name;
            });
          });

          for (let index = 0; index < count; index += 1) {
            links[index % 2]?.click();
          }
        }, FLOOD);
        await inFrame.getByRole('heading', { name: app.about }).waitFor();
        await page.waitForURL(`**${app.base}/about`);

        const lengthAfter = await page.evaluate(() => {
          return history.length;
        });

        // 90 routes in a loop add at most two entries (one for each 500 ms of the loop), and the first push drops the
        // Forward entry the test left behind: the history grows by at most one.
        expect(lengthAfter - lengthBefore).toBeLessThanOrEqual(1);

        const navigated = page.waitForEvent('framenavigated', {
          predicate: (candidate) => {
            return candidate === frame;
          },
        });

        await frame.evaluate(() => {
          location.reload();
        });
        await navigated;
        await inFrame.getByRole('heading', { name: app.about }).waitFor();
        expect(path()).toBe(`${app.base}/about`);
      },
      TEST_TIMEOUT,
    );
  });
}

test('no error reached the page', () => {
  expect(pageErrors).toEqual([]);
});
