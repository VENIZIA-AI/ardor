/**
 * Drives the framed ARDOR app of the foreign examples in one browser engine: the page inside the iframe keeps its
 * route in memory, the host owns the address bar and the Back and Forward buttons, a flood of routes cannot break
 * the history, and a reloaded frame opens the page the address bar shows.
 *
 * Needs `make build-all` first. The remote is built and served by `vite preview`, the host by `vite dev`.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-frame   (default: the installed Google Chrome)
 * Env:   E2E_ENGINE  the engine to drive; firefox and webkit need `playwright-core install` of that browser first
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { type Browser, chromium, firefox, type Page, webkit } from 'playwright-core';

import { E2EServers } from './servers.ts';

const { HOST_DIR, REMOTE_DIR, HOST_URL, MANIFEST_URL, SERVER_TIMEOUT } = E2EServers;
const TEST_TIMEOUT = 60_000;
const FLOOD = 90;
const ENGINE = process.env.E2E_ENGINE ?? 'chrome';

const launch = (opts: { profileDir: string }): Promise<Browser> => {
  const { profileDir } = opts;

  switch (ENGINE) {
    case 'firefox': {
      return firefox.launch({ headless: true });
    }
    case 'webkit': {
      return webkit.launch({ headless: true });
    }
    case 'chromium': {
      return chromium.launch({ headless: true, env: { ...process.env, TMPDIR: profileDir } });
    }
    default: {
      return chromium.launch({
        headless: true,
        channel: ENGINE === 'msedge' ? 'msedge' : 'chrome',
        env: { ...process.env, TMPDIR: profileDir },
      });
    }
  }
};

const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;

beforeAll(async () => {
  // A short folder: Chrome puts a unix socket under its profile and aborts past 107 characters.
  profileDir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'ardor-e2e-'));
  const launched = await launch({ profileDir });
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
  await E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: MANIFEST_URL });
  await E2EServers.start({ cwd: HOST_DIR, args: [], url: HOST_URL });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

describe(`a framed ARDOR app in ${ENGINE}`, () => {
  test(
    'the host owns Back and Forward, survives a flood and opens a deep link',
    async () => {
      const inFrame = page.frameLocator('iframe[title="notes"]');

      const path = (): string => {
        return new URL(page.url()).pathname;
      };

      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the framed remote' }).click();
      await inFrame.getByRole('heading', { name: 'Notes (framed ARDOR remote)' }).waitFor();
      expect(path()).toBe('/notes');

      await inFrame.getByRole('link', { name: 'Orders' }).click();
      await inFrame.getByRole('heading', { name: 'Orders (framed page)' }).waitFor();
      await page.waitForURL('**/notes/orders');
      // A second entry is written at most every 500 ms: the frame's next route would only replace this one.
      await Bun.sleep(600);
      await inFrame.getByRole('link', { name: 'About' }).click();
      await inFrame.getByRole('heading', { name: 'About (framed page)' }).waitFor();
      await page.waitForURL('**/notes/about');

      await page.goBack();
      await inFrame.getByRole('heading', { name: 'Orders (framed page)' }).waitFor();
      expect(path()).toBe('/notes/orders');

      await page.goBack();
      await inFrame.getByRole('heading', { name: 'Notes (framed ARDOR remote)' }).waitFor();
      expect(path()).toBe('/notes');

      await page.goForward();
      await inFrame.getByRole('heading', { name: 'Orders (framed page)' }).waitFor();
      expect(path()).toBe('/notes/orders');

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
      await inFrame.getByRole('heading', { name: 'About (framed page)' }).waitFor();
      await page.waitForURL('**/notes/about');

      const lengthAfter = await page.evaluate(() => {
        return history.length;
      });

      // 90 routes in a loop add at most two entries: one for each 500 ms of the loop.
      expect(lengthAfter - lengthBefore).toBeLessThanOrEqual(2);

      const navigated = page.waitForEvent('framenavigated', {
        predicate: (candidate) => {
          return candidate === frame;
        },
      });

      await frame.evaluate(() => {
        location.reload();
      });
      await navigated;
      await inFrame.getByRole('heading', { name: 'About (framed page)' }).waitFor();
      expect(path()).toBe('/notes/about');
    },
    TEST_TIMEOUT,
  );

  test('no error reached the page', () => {
    expect(pageErrors).toEqual([]);
  });
});
