/**
 * Drives the foreign-host and foreign-remote examples in Chrome: the host's dev server on :5173 loads the
 * remote from :5174, first from `vite build` + `vite preview`, then from `vite dev`. The ports are the
 * examples' own (both configs set `strictPort`, the remote's `base` and the host's remote list name them),
 * so a port in use stops the run. Every server is a child process of this file, stopped in `afterAll`.
 *
 * The tests of a mode share one page and run in order: a failure early can fail the ones after it. The preview mode
 * runs `vite build`, which overwrites `examples/foreign-remote/dist`.
 *
 * Needs `make build-all` first: the examples resolve the packages through dist.
 *
 * Usage: make e2e-foreign
 * Env:   CHROME_BIN  the Chrome to launch (default: the installed Google Chrome, `channel: 'chrome'`)
 */

import type { Subprocess } from 'bun';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, type CDPSession, chromium, type Page } from 'playwright-core';
import { E2EServers } from './servers.ts';

const { HOST_DIR, REMOTE_DIR, HOST_URL, MANIFEST_URL, SERVER_TIMEOUT } = E2EServers;
const TOKEN = 'demo-token-for-inventory';
const CYCLES = 100;
const MEASURE_TRIES = 10;
const MEASURE_WAIT_MS = 200;
const TEST_TIMEOUT = 60_000;

const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let cdp: CDPSession;
let remote: Subprocess | undefined;

/** Opens the host page and waits until the remote has rendered into it. */
const openHost = async (): Promise<void> => {
  await page.goto(HOST_URL);
  await page.getByRole('heading', { name: 'Inventory (ARDOR remote)' }).waitFor();
};

/** The computed styles both modes must agree on. */
const readStyles = async (): Promise<Record<string, Record<string, string> | null>> => {
  return page.evaluate(() => {
    const read = (opts: { selector: string; props: string[] }): Record<string, string> | null => {
      const element = document.querySelector(opts.selector);

      if (!element) {
        return null;
      }

      const style = getComputedStyle(element);

      return Object.fromEntries(
        opts.props.map((prop) => {
          return [prop, style.getPropertyValue(prop)];
        }),
      );
    };

    return {
      hostText: read({ selector: '.shell-text', props: ['font-size', 'color'] }),
      scopeRoot: read({ selector: '[data-foreign-scope="inventory"]', props: ['font-size'] }),
      card: read({
        selector: '.rounded-lg.border-2',
        props: [
          'font-size',
          'color',
          'border-top-color',
          'border-top-width',
          'padding-top',
          'border-radius',
        ],
      }),
      heading: read({ selector: 'h2', props: ['font-size', 'font-weight'] }),
      marker: read({
        selector: '.postcss-marker',
        props: ['text-decoration-line', 'text-decoration-style'],
      }),
    };
  });
};

const readDialog = async () => {
  return page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const overlay = dialog?.parentElement;
    const card = document.querySelector('.rounded-lg.border-2');

    if (!dialog || !overlay || !card) {
      return null;
    }

    const style = getComputedStyle(dialog);
    const box = overlay.getBoundingClientRect();
    const portalHost = overlay.closest('[data-foreign-scope]');

    return {
      color: style.color,
      background: style.backgroundColor,
      cardColor: getComputedStyle(card).color,
      overlayPosition: getComputedStyle(overlay).position,
      coversViewport: box.width === window.innerWidth && box.height === window.innerHeight,
      outsideCard: !card.contains(dialog),
      inScopedPortal: portalHost !== null && portalHost.closest('main') === null,
    };
  });
};

const readCardColors = async (): Promise<{ background: string; color: string }> => {
  return page.evaluate(() => {
    const card = document.querySelector('.rounded-lg.border-2');

    if (!card) {
      throw new Error('[e2e] the remote card is not on the page');
    }

    const style = getComputedStyle(card);

    return { background: style.backgroundColor, color: style.color };
  });
};

/** After a garbage collection: live listeners and nodes (Chrome's own counters), links and scope roots. */
const measureOnce = async () => {
  await cdp.send('HeapProfiler.collectGarbage');

  const { metrics } = await cdp.send('Performance.getMetrics');

  const metric = (name: string): number | undefined => {
    return metrics.find((entry) => {
      return entry.name === name;
    })?.value;
  };

  const dom = await page.evaluate(() => {
    return {
      links: document.querySelectorAll('link[rel="stylesheet"]').length,
      scopes: document.querySelectorAll('[data-foreign-scope]').length,
    };
  });

  return { listeners: metric('JSEventListeners'), nodes: metric('Nodes'), ...dom };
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

const toggleRemote = async (opts: { isShown: boolean }): Promise<void> => {
  const heading = page.getByRole('heading', { name: 'Inventory (ARDOR remote)' });

  await page
    .getByRole('button', { name: opts.isShown ? 'Show the remote' : 'Hide the remote' })
    .click();
  await heading.waitFor({ state: opts.isShown ? 'visible' : 'detached' });
};

beforeAll(async () => {
  const executablePath = process.env.CHROME_BIN;
  // A short folder: Chrome puts a unix socket under its profile and aborts with "Socket path too long" past 107
  // characters, which a checkout under a deep home folder exceeds. TMPDIR keeps Chrome's own temporary files in it.
  profileDir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'ardor-e2e-'));

  const launched = await chromium.launch({
    executablePath,
    env: { ...process.env, TMPDIR: profileDir },
    channel: executablePath === undefined ? 'chrome' : undefined,
    headless: true,
  });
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
  const session = await opened.context().newCDPSession(opened);
  cdp = session;
  await cdp.send('Performance.enable');
  await E2EServers.start({ cwd: HOST_DIR, args: [], url: HOST_URL });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

const styles = new Map<string, Awaited<ReturnType<typeof readStyles>>>();

const modes = [
  {
    name: 'preview',
    start: async (): Promise<Subprocess> => {
      E2EServers.build({ cwd: REMOTE_DIR, label: 'remote' });

      return E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: MANIFEST_URL });
    },
  },
  {
    name: 'dev',
    start: (): Promise<Subprocess> => {
      return E2EServers.start({ cwd: REMOTE_DIR, args: [], url: MANIFEST_URL });
    },
  },
];

for (const mode of modes) {
  describe(`the remote on vite ${mode.name}`, () => {
    beforeAll(async () => {
      await E2EServers.stop({ server: remote });
      await E2EServers.waitUntil({
        label: 'port 5174 to close',
        check: async () => {
          const isOpen = await E2EServers.answers({ url: MANIFEST_URL });

          return !isOpen;
        },
      });
      const started = await mode.start();
      remote = started;
      // The first load can make Vite optimize dependencies and reload the page: warm up and drop its errors, then load afresh; errors of that second load count.
      await openHost();
      pageErrors.length = 0;
      await openHost();
    }, SERVER_TIMEOUT);

    if (mode.name === 'preview') {
      test(`${CYCLES} hide and show cycles leave listeners, nodes and links flat`, async () => {
        await toggleRemote({ isShown: false });
        await toggleRemote({ isShown: true });

        const shown = await measure();

        await toggleRemote({ isShown: false });

        const baseline = await measure();

        for (let cycle = 0; cycle < CYCLES; cycle += 1) {
          await toggleRemote({ isShown: true });
          await toggleRemote({ isShown: false });
        }

        const after = await measure();

        expect(baseline.listeners).toBeGreaterThan(0);
        expect(baseline.nodes).toBeGreaterThan(0);
        expect(after).toEqual(baseline);
        expect(baseline.scopes).toBe(0);
        expect(shown.links).toBeGreaterThan(baseline.links);

        await toggleRemote({ isShown: true });
        const reshown = await measure();
        expect(reshown.links).toBe(shown.links);
      }, 180_000);
    }

    test(
      'the remote renders at 40px while the host text stays 16px',
      async () => {
        const read = await readStyles();

        styles.set(mode.name, read);
        expect(read.scopeRoot?.['font-size']).toBe('40px');
        expect(read.card?.['font-size']).toBe('40px');
        expect(read.hostText?.['font-size']).toBe('16px');
        expect(read.marker?.['text-decoration-line']).toBe('underline');
      },
      TEST_TIMEOUT,
    );

    test(
      'the host token reaches the remote over IPC',
      async () => {
        await page.getByRole('button', { name: 'Ask the host for a token' }).click();
        await page.getByText(TOKEN, { exact: true }).waitFor();
      },
      TEST_TIMEOUT,
    );

    test(
      'the host calls a command of the remote and shows the answer',
      async () => {
        await page.getByRole('button', { name: 'Count the items of the remote' }).click();
        await page.getByText('Stock of A-100: 3', { exact: true }).waitFor();
      },
      TEST_TIMEOUT,
    );

    test(
      'a THEME_CHANGED broadcast reaches the remote and turns it dark',
      async () => {
        const light = await readCardColors();

        await page.getByRole('button', { name: 'Theme: light' }).click();
        await page.getByText('Theme from the host: dark').waitFor();

        const dark = await readCardColors();
        expect(dark).toEqual({
          background: 'rgb(0, 0, 0)',
          color: 'rgb(255, 255, 255)',
        });

        await page.getByRole('button', { name: 'Theme: dark' }).click();
        await page.getByText('Theme from the host: light').waitFor();

        const back = await readCardColors();
        expect(back).toEqual(light);
      },
      TEST_TIMEOUT,
    );

    test(
      'a dark class on <html> turns the remote dark too',
      async () => {
        await page.evaluate(() => {
          document.documentElement.classList.add('dark');
        });
        const dark = await readCardColors();

        await page.evaluate(() => {
          document.documentElement.classList.remove('dark');
        });

        expect(dark).toEqual({ background: 'rgb(0, 0, 0)', color: 'rgb(255, 255, 255)' });
      },
      TEST_TIMEOUT,
    );

    test(
      'the dialog in the portal container is styled by the remote and covers the viewport',
      async () => {
        await page.getByRole('button', { name: 'Open dialog' }).click();
        await page.getByRole('dialog', { name: 'Inventory dialog' }).waitFor();

        const dialog = await readDialog();

        expect(dialog?.color).toBe(dialog?.cardColor);
        expect(dialog).toMatchObject({
          background: 'rgb(255, 255, 255)',
          overlayPosition: 'fixed',
          coversViewport: true,
          outsideCard: true,
          inScopedPortal: true,
        });

        const host = await page.evaluate(() => {
          const text = document.querySelector('.shell-text');

          return text ? getComputedStyle(text).color : '';
        });

        expect(dialog?.color).not.toBe(host);

        await page.getByRole('button', { name: 'Close' }).click();
        await page.getByRole('dialog').waitFor({ state: 'detached' });
      },
      TEST_TIMEOUT,
    );

    test(
      'a framed remote talks both ways, survives a frame reload and leaves nothing behind',
      async () => {
        const frames = page.locator('iframe[title="notes"]');
        const inFrame = page.frameLocator('iframe[title="notes"]');

        await page.getByRole('button', { name: 'Show the framed remote' }).click();
        await inFrame.getByRole('heading', { name: 'Notes (framed ARDOR remote)' }).waitFor();
        const sandbox = await frames.getAttribute('sandbox');

        expect(sandbox).toBe('allow-scripts allow-forms allow-same-origin');

        await inFrame.getByRole('button', { name: 'Ask the host for a frame token' }).click();
        await inFrame.getByText('demo-token-for-notes', { exact: true }).waitFor();

        await page.getByRole('button', { name: 'Count the items of the framed remote' }).click();
        await page.getByText('Stock of NOTE-1: 7', { exact: true }).waitFor();

        await page.getByRole('button', { name: /^Theme: / }).click();
        await inFrame.getByText('Frame theme from the host: dark').waitFor();
        await page.getByRole('button', { name: /^Theme: / }).click();
        await inFrame.getByText('Frame theme from the host: light').waitFor();

        const frame = page.frames().find((candidate) => {
          return candidate.url().endsWith('/framed.html');
        });

        if (!frame) {
          throw new Error('[e2e] the framed page is not among the frames');
        }

        // The old page still shows its heading: wait for the new document first, then for its heading, which
        // appears only after the page has connected and bound its command.
        const reloaded = page.waitForEvent('framenavigated', {
          predicate: (candidate) => {
            return candidate === frame;
          },
        });

        await frame.evaluate(() => {
          location.reload();
        });
        await reloaded;
        await inFrame.getByRole('heading', { name: 'Notes (framed ARDOR remote)' }).waitFor();
        await page.getByRole('button', { name: 'Count the items of the remote' }).click();
        await page.getByText('Stock of A-100: 3', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Count the items of the framed remote' }).click();
        await page.getByText('Stock of NOTE-1: 7', { exact: true }).waitFor();

        await page.getByRole('button', { name: 'Hide the framed remote' }).click();
        await frames.waitFor({ state: 'detached' });
        const remaining = await frames.count();

        expect(remaining).toBe(0);
      },
      TEST_TIMEOUT,
    );

    test('no error reached the page', () => {
      expect(pageErrors).toEqual([]);
    });
  });
}

test('vite dev and vite preview give the same computed styles', () => {
  expect(styles.size).toBe(2);
  expect(styles.get('dev')).toEqual(styles.get('preview'));
  expect(styles.get('preview')?.card).not.toBeNull();
});
