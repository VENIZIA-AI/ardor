/**
 * Drives a remote written in another framework (E2E_REMOTE: vue, svelte, preact) next to the React remote in the foreign
 * host, in one browser engine: the channel works both ways, its CSS equals the React remote's under @scope, and a
 * hundred show and hide cycles leave nothing behind. The remote is built and served by `vite preview` on its port
 * (:5175 Vue, :5176 Svelte, :5177 Preact), the React remote the same on :5174, the host by `vite dev` on :5173.
 *
 * Needs `make build-all` first. A cycle check reads Chrome's own counters (listeners and nodes) in a Chromium
 * based engine; Firefox and WebKit have none, so there it counts the nodes, scope roots and links of the page.
 *
 * Usage: E2E_REMOTE=vue|svelte|preact E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-vue|e2e-svelte|e2e-preact
 * Env:   E2E_REMOTE  the remote to drive
 *        E2E_ENGINE  the engine to drive (default: the installed Google Chrome); firefox and webkit need
 *                    `playwright-core install` of that browser first
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Browser, CDPSession, Page } from 'playwright-core';

import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const { HOST_DIR, REMOTE_DIR, HOST_URL, MANIFEST_URL, SERVER_TIMEOUT } = E2EServers;

const REMOTES = {
  vue: {
    label: 'Vue',
    dir: E2EServers.VUE_DIR,
    manifestUrl: E2EServers.VUE_MANIFEST_URL,
    scope: 'stock',
    title: 'Stock',
    count: 8,
  },
  svelte: {
    label: 'Svelte',
    dir: E2EServers.SVELTE_DIR,
    manifestUrl: E2EServers.SVELTE_MANIFEST_URL,
    scope: 'tally',
    title: 'Tally',
    count: 5,
  },
  preact: {
    label: 'Preact',
    dir: E2EServers.PREACT_DIR,
    manifestUrl: E2EServers.PREACT_MANIFEST_URL,
    scope: 'counter',
    title: 'Counter',
    count: 11,
  },
};

const REMOTE_NAME = process.env.E2E_REMOTE ?? '';
const SELECTED = Object.entries(REMOTES).find(([name]) => {
  return name === REMOTE_NAME;
})?.[1];

if (!SELECTED) {
  throw new Error(
    `[e2e] E2E_REMOTE is "${REMOTE_NAME}": use one of ${Object.keys(REMOTES).join(', ')}`,
  );
}

const { label, scope, title, count } = SELECTED;
const lower = title.toLowerCase();
const TEST_TIMEOUT = 60_000;
const CYCLES = 100;
const MEASURE_TRIES = 10;
const MEASURE_WAIT_MS = 200;
const WARM_UP_CYCLES = 3;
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

const toggleRemote = async (opts: { isShown: boolean }): Promise<void> => {
  const heading = page.getByRole('heading', { name: `${title} (${label} remote)` });

  await page
    .getByRole('button', {
      name: opts.isShown ? `Show the ${label} remote` : `Hide the ${label} remote`,
    })
    .click();
  await heading.waitFor({ state: opts.isShown ? 'visible' : 'detached' });

  if (!opts.isShown) {
    // The element leaves before the host's async destroy has unmounted the app and detached the stylesheets.
    await page.waitForFunction((scopeName) => {
      return document.querySelectorAll(`[data-foreign-scope="${scopeName}"]`).length === 0;
    }, scope);
  }
};

/** The page after a garbage collection (Chromium: Chrome's counters too): what a mount cycle must not grow. */
const measureOnce = async () => {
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

/** The reading once it stops changing: Chrome frees a last listener a little after the garbage collection. */
const measure = async () => {
  let previous = await measureOnce();

  for (let attempt = 0; attempt < MEASURE_TRIES; attempt += 1) {
    await page.waitForTimeout(MEASURE_WAIT_MS);

    const current = await measureOnce();

    if (JSON.stringify(current) === JSON.stringify(previous)) {
      return current;
    }

    previous = current;
  }

  return previous;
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
  E2EServers.build({ cwd: SELECTED.dir, label: `${label} remote` });
  await E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: MANIFEST_URL });
  await E2EServers.start({ cwd: SELECTED.dir, args: ['preview'], url: SELECTED.manifestUrl });
  await E2EServers.start({ cwd: HOST_DIR, args: [], url: HOST_URL });
  // The first load can make Vite optimize dependencies and reload the page: warm up, drop its errors, load afresh.
  await page.goto(HOST_URL);
  await page.getByRole('heading', { name: 'Inventory (ARDOR remote)' }).waitFor();
  pageErrors.length = 0;
  await page.goto(HOST_URL);
  await page.getByRole('heading', { name: 'Inventory (ARDOR remote)' }).waitFor();
  await toggleRemote({ isShown: true });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

describe(`a ${label} remote over federation in ${E2EEngine.NAME}`, () => {
  test(
    'C28: the channel works both ways',
    async () => {
      await page.getByRole('button', { name: `Ask the host for a ${lower} token` }).click();
      await page.getByText(`demo-token-for-${lower}`, { exact: true }).waitFor();

      await page.getByRole('button', { name: `Count the items of the ${label} remote` }).click();
      await page.getByText(`Stock of A-100: ${count}`, { exact: true }).waitFor();

      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText(`${title} theme: dark`, { exact: true }).waitFor();
      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText(`${title} theme: light`, { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(
    `C29: the ${label} card has the computed styles of the React card, and neither leaks into the host`,
    async () => {
      const react = await readStyle({ selector: '.rounded-lg.border-2', props: CARD_PROPS });
      const other = await readStyle({ selector: '.card', props: CARD_PROPS });
      const scopeRoot = await readStyle({
        selector: `[data-foreign-scope="${scope}"]`,
        props: ['font-size'],
      });
      const hostText = await readStyle({ selector: '.shell-text', props: ['font-size'] });

      expect(other).toEqual(react);
      expect(scopeRoot['font-size']).toBe('40px');
      expect(hostText['font-size']).toBe('16px');

      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText(`${title} theme: dark`, { exact: true }).waitFor();
      await page.getByText('Theme from the host: dark', { exact: true }).waitFor();

      const reactDark = await readStyle({ selector: '.rounded-lg.border-2', props: CARD_PROPS });
      const otherDark = await readStyle({ selector: '.card', props: CARD_PROPS });

      expect(otherDark).toEqual(reactDark);
      expect(otherDark['background-color']).toBe('rgb(0, 0, 0)');

      await page.getByRole('button', { name: /^Theme: / }).click();
      await page.getByText(`${title} theme: light`, { exact: true }).waitFor();
      await page.getByText('Theme from the host: light', { exact: true }).waitFor();
    },
    TEST_TIMEOUT,
  );

  test(`C30: ${CYCLES} show and hide cycles leave the page as it was`, async () => {
    await toggleRemote({ isShown: false });

    // The first cycles load chunks and fill the caches of the framework and of Chrome: what they keep is not a leak.
    for (let cycle = 0; cycle < WARM_UP_CYCLES; cycle += 1) {
      await toggleRemote({ isShown: true });
      await toggleRemote({ isShown: false });
    }

    const baseline = await measure();

    for (let cycle = 0; cycle < CYCLES; cycle += 1) {
      await toggleRemote({ isShown: true });
      await toggleRemote({ isShown: false });
    }

    const after = await measure();

    expect(after).toEqual(baseline);

    if (E2EEngine.isChromium) {
      expect(baseline.listeners).toBeGreaterThan(0);
      expect(baseline.chromeNodes).toBeGreaterThan(0);
    }

    // The answer of the React remote (3) replaces the answer of the other remote on the page, so the wait below is for a new one.
    await page.getByRole('button', { name: 'Count the items of the remote' }).click();
    await page.getByText('Stock of A-100: 3', { exact: true }).waitFor();

    await toggleRemote({ isShown: true });
    await page.getByRole('button', { name: `Count the items of the ${label} remote` }).click();
    await page.getByText(`Stock of A-100: ${count}`, { exact: true }).waitFor();
  }, 180_000);

  test('no error reached the page', () => {
    expect(pageErrors).toEqual([]);
  });
});
