/**
 * Drives the Vue remote (examples/foreign-vue-remote) next to the React remote in the foreign host, in one browser
 * engine: the channel works both ways, its CSS equals the React remote's under @scope, and a hundred show and hide
 * cycles leave nothing behind. The Vue remote is built and served by `vite preview` on :5175, the React remote the
 * same on :5174, the host by `vite dev` on :5173.
 *
 * Needs `make build-all` first. A cycle check reads Chrome's own counters (listeners and nodes) in a Chromium
 * based engine; Firefox and WebKit have none, so there it counts the nodes, scope roots and links of the page.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-vue   (default: the installed Google Chrome)
 * Env:   E2E_ENGINE  the engine to drive; firefox and webkit need `playwright-core install` of that browser first
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Browser, CDPSession, Page } from 'playwright-core';

import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { HOST_DIR, REMOTE_DIR, VUE_DIR, HOST_URL, MANIFEST_URL, VUE_MANIFEST_URL, SERVER_TIMEOUT } =
  E2EServers;
const TEST_TIMEOUT = 60_000;
const CYCLES = 100;
const CARD_PROPS = [
  'font-size',
  'color',
  'border-top-color',
  'border-top-width',
  'border-top-style',
  'padding-top',
  'border-radius',
  'background-color',
];

const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let cdp: CDPSession | undefined;

/** The computed values of `props` on the first element that matches `selector`. */
const readStyle = async (opts: {
  selector: string;
  props: string[];
}): Promise<Record<string, string>> => {
  return page.evaluate((read) => {
    const element = document.querySelector(read.selector);

    if (!element) {
      throw new Error(`[e2e] nothing matches ${read.selector}`);
    }

    const style = getComputedStyle(element);

    return Object.fromEntries(
      read.props.map((prop) => {
        return [prop, style.getPropertyValue(prop)];
      }),
    );
  }, opts);
};

const toggleVue = async (opts: { isShown: boolean }): Promise<void> => {
  const heading = page.getByRole('heading', { name: 'Stock (Vue remote)' });

  await page
    .getByRole('button', { name: opts.isShown ? 'Show the Vue remote' : 'Hide the Vue remote' })
    .click();
  await heading.waitFor({ state: opts.isShown ? 'visible' : 'detached' });

  if (!opts.isShown) {
    // The element leaves before the host's async destroy has unmounted the app and detached the stylesheets.
    await page.waitForFunction(() => {
      return document.querySelectorAll('[data-foreign-scope="stock"]').length === 0;
    });
  }
};

/** The page after a garbage collection (Chromium: Chrome's counters too): what a mount cycle must not grow. */
const measure = async () => {
  const counters: { listeners?: number; chromeNodes?: number } = {};

  if (cdp) {
    await cdp.send('HeapProfiler.collectGarbage');

    const { metrics } = await cdp.send('Performance.getMetrics');

    const metric = (name: string): number | undefined => {
      return metrics.find((entry) => {
        return entry.name === name;
      })?.value;
    };

    counters.listeners = metric('JSEventListeners');
    counters.chromeNodes = metric('Nodes');
  }

  const dom = await page.evaluate(() => {
    return {
      elements: document.getElementsByTagName('*').length,
      scopes: document.querySelectorAll('[data-foreign-scope]').length,
      links: document.querySelectorAll('link[rel="stylesheet"]').length,
    };
  });

  return { ...counters, ...dom };
};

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

  if (E2EEngine.isChromium) {
    const session = await opened.context().newCDPSession(opened);
    cdp = session;
    await session.send('Performance.enable');
  }

  E2EServers.build({ cwd: REMOTE_DIR, label: 'React remote' });
  E2EServers.build({ cwd: VUE_DIR, label: 'Vue remote' });
  await E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: MANIFEST_URL });
  await E2EServers.start({ cwd: VUE_DIR, args: ['preview'], url: VUE_MANIFEST_URL });
  await E2EServers.start({ cwd: HOST_DIR, args: [], url: HOST_URL });
  // The first load can make Vite optimize dependencies and reload the page: warm up, drop its errors, load afresh.
  await page.goto(HOST_URL);
  await page.getByRole('heading', { name: 'Inventory (ARDOR remote)' }).waitFor();
  pageErrors.length = 0;
  await page.goto(HOST_URL);
  await page.getByRole('heading', { name: 'Inventory (ARDOR remote)' }).waitFor();
  await toggleVue({ isShown: true });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

describe(`a Vue remote over federation in ${E2EEngine.NAME}`, () => {
  test(
    'C28: the channel works both ways',
    async () => {
      await page.getByRole('button', { name: 'Ask the host for a stock token' }).click();
      await page.getByText('demo-token-for-stock', { exact: true }).waitFor();

      await page.getByRole('button', { name: 'Count the items of the Vue remote' }).click();
      await page.getByText('Stock of A-100: 8', { exact: true }).waitFor();

      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText('Stock theme: dark', { exact: true }).waitFor();
      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText('Stock theme: light', { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    'C29: the Vue card has the computed styles of the React card, and neither leaks into the host',
    async () => {
      const react = await readStyle({ selector: '.rounded-lg.border-2', props: CARD_PROPS });
      const vue = await readStyle({ selector: '.card', props: CARD_PROPS });
      const scopeRoot = await readStyle({
        selector: '[data-foreign-scope="stock"]',
        props: ['font-size'],
      });
      const hostText = await readStyle({ selector: '.shell-text', props: ['font-size'] });

      expect(vue).toEqual(react);
      expect(scopeRoot['font-size']).toBe('40px');
      expect(hostText['font-size']).toBe('16px');

      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText('Stock theme: dark', { exact: true }).waitFor();
      await page.getByText('Theme from the host: dark', { exact: true }).waitFor();

      const reactDark = await readStyle({ selector: '.rounded-lg.border-2', props: CARD_PROPS });
      const vueDark = await readStyle({ selector: '.card', props: CARD_PROPS });

      expect(vueDark).toEqual(reactDark);
      expect(vueDark['background-color']).toBe('rgb(0, 0, 0)');

      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText('Stock theme: light', { exact: true }).waitFor();
      await page.getByText('Theme from the host: light', { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(`C30: ${CYCLES} show and hide cycles leave the page as it was`, async () => {
    await toggleVue({ isShown: false });

    const baseline = await measure();

    for (let cycle = 0; cycle < CYCLES; cycle += 1) {
      await toggleVue({ isShown: true });
      await toggleVue({ isShown: false });
    }

    const after = await measure();

    expect(after).toEqual(baseline);

    if (E2EEngine.isChromium) {
      expect(baseline.listeners).toBeGreaterThan(0);
      expect(baseline.chromeNodes).toBeGreaterThan(0);
    }

    // The answer of the React remote (3) replaces the Vue answer (8) on the page, so the wait below is for a new one.
    await page.getByRole('button', { name: 'Count the items of the remote' }).click();
    await page.getByText('Stock of A-100: 3', { exact: true }).waitFor();

    await toggleVue({ isShown: true });
    await page.getByRole('button', { name: 'Count the items of the Vue remote' }).click();
    await page.getByText('Stock of A-100: 8', { exact: true }).waitFor();
  }, 180_000);

  test('no error reached the page', () => {
    expect(pageErrors).toEqual([]);
  });
});
