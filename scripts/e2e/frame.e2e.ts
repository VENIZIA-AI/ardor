/**
 * Drives the framed apps of the foreign examples (the React, Vue and Next.js apps) in one browser engine: the page
 * inside the iframe keeps its route, the host owns the address bar and the Back and Forward buttons, the host calls the
 * page over the channel, a flood of routes cannot break the history, and a page loaded afresh opens the route the
 * address bar shows.
 *
 * Needs `make build-all` first. The remotes are built and served by `vite preview` (:5174 React, :5175 Vue), the Next.js
 * app by `next build` and `next start` (:5178), the host by `vite dev`.
 *
 * Usage: E2E_ENGINE=chrome|chromium|msedge|firefox|webkit make e2e-frame   (default: the installed Google Chrome)
 * Env:   E2E_ENGINE  the engine to drive; firefox and webkit need `playwright-core install` of that browser first
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page, Request } from 'playwright-core';
import { E2EEngine } from './engine.ts';
import { E2EServers } from './servers.ts';

const {
  HOST_DIR,
  REMOTE_DIR,
  VUE_DIR,
  NEXT_DIR,
  HOST_URL,
  MANIFEST_URL,
  VUE_MANIFEST_URL,
  NEXT_URL,
  SERVER_TIMEOUT,
} = E2EServers;
const TEST_TIMEOUT = 60_000;
const FLOOD = 90;
const COUNT_ATTEMPTS = 20;
const ENGINE = E2EEngine.NAME;

const APPS = [
  {
    name: 'React',
    title: 'notes',
    port: '5174',
    entry: '/framed.html',
    count: { button: 'Count the items of the framed remote', text: 'Stock of NOTE-1: 7' },
    show: 'Show the framed remote',
    base: '/notes',
    home: 'Notes (framed ARDOR remote)',
    orders: 'Orders (framed page)',
    about: 'About (framed page)',
  },
  {
    name: 'Vue',
    title: 'ledger',
    port: '5175',
    entry: '/framed.html',
    count: { button: 'Count the items of the Vue frame', text: 'Stock of LEDGER-1: 4' },
    show: 'Show the Vue frame',
    base: '/ledger',
    home: 'Ledger (framed Vue app)',
    orders: 'Orders (framed Vue page)',
    about: 'About (framed Vue page)',
  },
  {
    name: 'Next',
    title: 'console',
    port: '5178',
    entry: '/',
    count: { button: 'Count the items of the Next frame', text: 'Stock of CONSOLE-1: 6' },
    show: 'Show the Next frame',
    base: '/console',
    home: 'Console (framed Next app)',
    orders: 'Orders (framed Next page)',
    about: 'About (framed Next page)',
  },
];

const pageErrors: string[] = [];
const pageWarnings: string[] = [];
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

    if (message.type() === 'warning') {
      pageWarnings.push(message.text());
    }
  });
  E2EServers.build({ cwd: REMOTE_DIR, label: 'remote' });
  E2EServers.build({ cwd: VUE_DIR, label: 'Vue remote' });
  E2EServers.build({
    cwd: NEXT_DIR,
    label: 'Next app',
    command: E2EServers.next({ cwd: NEXT_DIR, args: ['build'] }),
  });
  await E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: MANIFEST_URL });
  await E2EServers.start({ cwd: VUE_DIR, args: ['preview'], url: VUE_MANIFEST_URL });
  await E2EServers.start({
    cwd: NEXT_DIR,
    args: [],
    url: NEXT_URL,
    command: E2EServers.next({ cwd: NEXT_DIR, args: ['start', '-p', '5178'] }),
  });
  await E2EServers.start({ cwd: HOST_DIR, args: [], url: HOST_URL });
}, SERVER_TIMEOUT);

afterAll(async () => {
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

/**
 * Asks the framed page to count its items. A server-rendered page (Next) shows its heading before it hydrates and
 * opens the channel, so a call made too early gets no answer: ask again until the page answers.
 */
const countOverChannel = async (opts: { app: (typeof APPS)[number] }): Promise<void> => {
  const { app } = opts;
  const answer = page.getByText(app.count.text, { exact: true });

  for (let attempt = 0; attempt < COUNT_ATTEMPTS - 1; attempt += 1) {
    await page.getByRole('button', { name: app.count.button }).click();

    // No answer within a second: the page has not opened its channel yet.
    for (let poll = 0; poll < 10; poll += 1) {
      const shown = await answer.count();

      if (shown > 0) {
        return;
      }

      await Bun.sleep(100);
    }
  }

  await page.getByRole('button', { name: app.count.button }).click();
  await answer.waitFor({ timeout: 1000 });
};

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

        // The host calls the framed page over the channel: the page answers from its own COUNT_ITEMS handler.
        await countOverChannel({ app });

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
          return new URL(candidate.url()).port === app.port;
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

        // A new load of the app's entry page, not of its current URL: a framework that writes its own address bar
        // (Next) would reload straight onto the route, and the host's deep link would go untested.
        await frame.evaluate((entry) => {
          location.assign(entry);
        }, app.entry);
        await navigated;
        await inFrame.getByRole('heading', { name: app.about }).waitFor();
        expect(path()).toBe(`${app.base}/about`);

        // A link of the host inside the base path (a router's `<Link>` calls `pushState`) moves the open frame, Back returns to the page
        // before the link, and the host's own write for the frame's answering route sends nothing back.
        await page.evaluate((target) => {
          history.pushState(null, '', target);
        }, `${app.base}/orders`);
        await inFrame.getByRole('heading', { name: app.orders }).waitFor();
        await Bun.sleep(600);

        expect(path()).toBe(`${app.base}/orders`);

        await page.goBack();
        await inFrame.getByRole('heading', { name: app.about }).waitFor();
        expect(path()).toBe(`${app.base}/about`);
      },
      TEST_TIMEOUT,
    );
  });
}

describe(`a tunnel from a framed page in ${ENGINE}`, () => {
  test(
    'reaches a federated remote and another framed page without the host in between',
    async () => {
      const notes = page.frameLocator('iframe[title="notes"]');

      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the Vue frame' }).click();
      await page
        .frameLocator('iframe[title="ledger"]')
        .getByRole('heading', { name: 'Ledger (framed Vue app)' })
        .waitFor();
      await page.getByRole('button', { name: 'Show the framed remote' }).click();
      await notes.getByRole('heading', { name: 'Notes (framed ARDOR remote)' }).waitFor();

      // The federated inventory remote is shown by default: the framed page is the caller, the federated remote the callee.
      await notes.getByRole('button', { name: 'Open a tunnel to inventory' }).click();
      await notes
        .getByText('Tunnel to inventory: level 3', { exact: true })
        .waitFor({ timeout: 10_000 });

      // The callee is a framed page too: both ends hold a MessagePort that crossed a postMessage.
      await notes.getByRole('button', { name: 'Open a tunnel to ledger' }).click();
      await notes
        .getByText('Tunnel to ledger: level 4', { exact: true })
        .waitFor({ timeout: 10_000 });
    },
    TEST_TIMEOUT,
  );
});

describe(`an isolated page in ${ENGINE}`, () => {
  test(
    'connects, answers a command and has no storage',
    async () => {
      const inFrame = page.frameLocator('iframe[title="sealed"]');

      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the sealed frame' }).click();
      await inFrame.getByRole('heading', { name: 'Sealed page' }).waitFor();

      const app = {
        ...APPS[1],
        count: { button: 'Count the items of the sealed frame', text: 'Stock of SEALED-1: 2' },
      };

      if (!app) {
        throw new Error('[e2e] no app');
      }

      await countOverChannel({ app });

      const storage = await inFrame.locator('#storage').textContent();
      const history = await inFrame.locator('#history').textContent();

      // What each engine does is the finding: it goes to the log and the docs.
      console.info(`[e2e] sealed page in ${ENGINE}: ${storage} | ${history}`);
      expect(storage).not.toBe('localStorage: allowed');
    },
    TEST_TIMEOUT,
  );
});

describe(`a frame that stops answering in ${ENGINE}`, () => {
  test(
    'the host shows the error view, and retry brings the page back',
    async () => {
      const inFrame = page.frameLocator('iframe[title="beat"]');

      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the beat frame' }).click();
      await inFrame.getByRole('heading', { name: 'Beat page' }).waitFor();
      await inFrame.locator('#leave').click();
      await page.getByRole('alert').getByText('stopped answering').waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: 'Retry the frame' }).click();
      await inFrame.getByRole('heading', { name: 'Beat page' }).waitFor();
    },
    TEST_TIMEOUT,
  );
});

describe(`an ARDOR admin app in a frame in ${ENGINE}`, () => {
  const path = (): string => {
    return new URL(page.url()).pathname;
  };

  const orders = 'Orders (framed ARDOR admin)';
  const order = 'Order 1 (framed ARDOR admin)';

  test(
    'mounts, moves the address bar, goes back, and mounts again without a console message',
    async () => {
      const inFrame = page.frameLocator('iframe[title="admin"]');

      await page.goto(HOST_URL);

      for (const _round of [1, 2]) {
        await page.getByRole('button', { name: 'Show the admin frame' }).click();
        await inFrame.getByRole('heading', { name: orders }).waitFor();
        await page.waitForURL('**/admin/orders');

        await Bun.sleep(600);
        await inFrame.getByRole('link', { name: 'Order 1' }).click();
        await inFrame.getByRole('heading', { name: order }).waitFor();
        await page.waitForURL('**/admin/orders/1/show');

        await page.goBack();
        await inFrame.getByRole('heading', { name: orders }).waitFor();
        expect(path()).toBe('/admin/orders');

        await page.getByRole('button', { name: 'Hide the admin frame' }).click();
        await page.locator('iframe[title="admin"]').waitFor({ state: 'detached' });
      }
    },
    TEST_TIMEOUT,
  );

  test(
    'the iframe options are on the frame and the base attributes stay',
    async () => {
      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the admin frame' }).click();

      const frame = page.locator('iframe[title="admin"]');

      await frame.waitFor();

      const className = await frame.getAttribute('class');
      const allow = await frame.getAttribute('allow');

      expect(className).toBe('admin-frame');
      expect(allow).toBe('clipboard-write');

      const referrerPolicy = await frame.getAttribute('referrerpolicy');
      const sandbox = await frame.getAttribute('sandbox');
      const style = await frame.evaluate((element: HTMLElement) => {
        return {
          border: element.style.borderTopWidth,
          width: element.style.width,
          height: element.style.height,
          minHeight: element.style.minHeight,
        };
      });

      expect(referrerPolicy).toBe('no-referrer');
      expect(sandbox).toBe('allow-scripts allow-forms allow-same-origin');
      expect(style).toEqual({ border: '0px', width: '100%', height: '100%', minHeight: '240px' });
    },
    TEST_TIMEOUT,
  );

  test(
    'with history off the frame moves and the address bar stays',
    async () => {
      const inFrame = page.frameLocator('iframe[title="admin-quiet"]');

      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the quiet admin frame' }).click();
      await inFrame.getByRole('heading', { name: orders }).waitFor();
      await Bun.sleep(600);
      await inFrame.getByRole('link', { name: 'Order 1' }).click();
      await inFrame.getByRole('heading', { name: order }).waitFor();
      await Bun.sleep(600);

      expect(path()).toBe('/admin-quiet');
    },
    TEST_TIMEOUT,
  );

  test(
    'with a push interval of zero every route adds an entry',
    async () => {
      const inFrame = page.frameLocator('iframe[title="admin-fast"]');

      await page.goto(HOST_URL);
      await page.getByRole('button', { name: 'Show the fast admin frame' }).click();
      await inFrame.getByRole('heading', { name: orders }).waitFor();
      await page.waitForURL('**/admin-fast/orders');

      const before = await page.evaluate(() => {
        return history.length;
      });

      await inFrame.getByRole('link', { name: 'Order 1' }).click();
      await inFrame.getByRole('heading', { name: order }).waitFor();
      await page.waitForURL('**/admin-fast/orders/1/show');
      await inFrame.getByRole('link', { name: 'Back to the orders' }).click();
      await inFrame.getByRole('heading', { name: orders }).waitFor();
      await page.waitForURL('**/admin-fast/orders');

      const after = await page.evaluate(() => {
        return history.length;
      });

      expect(after - before).toBe(2);
    },
    TEST_TIMEOUT,
  );

  test(
    'a lazy frame below the fold does not connect until it is scrolled to, and shows no error meanwhile',
    async () => {
      const inFrame = page.frameLocator('iframe[title="admin-lazy"]');

      const requested: string[] = [];

      const onRequest = (request: Request): void => {
        requested.push(request.url());
      };

      await page.goto(HOST_URL);
      page.on('request', onRequest);
      await page.getByRole('button', { name: 'Show the lazy admin frame' }).click();
      await page.locator('iframe[title="admin-lazy"]').waitFor({ state: 'attached' });

      const loading = await page.locator('iframe[title="admin-lazy"]').getAttribute('loading');

      expect(loading).toBe('lazy');
      await Bun.sleep(1500);

      const before = requested.filter((url) => {
        return url.includes('admin-framed.html');
      });

      expect(before).toEqual([]);

      const headings = await inFrame.getByRole('heading', { name: orders }).count();
      const alerts = await page.getByRole('alert').count();

      expect(headings).toBe(0);
      expect(alerts).toBe(0);

      await page.locator('iframe[title="admin-lazy"]').scrollIntoViewIfNeeded();
      await inFrame.getByRole('heading', { name: orders }).waitFor({ timeout: 15_000 });
      page.off('request', onRequest);

      const after = requested.filter((url) => {
        return url.includes('admin-framed.html');
      });

      expect(after).toHaveLength(1);
    },
    TEST_TIMEOUT,
  );
});

test('no error and no warning reached the page', () => {
  // Chrome says this of every frame with the base sandbox (scripts and its own origin), which is the documented
  // default; `isFullyIsolated` leaves the origin out. Any other warning is a failure.
  const SANDBOX_NOTICE = /^An iframe which has both allow-scripts and allow-same-origin/;
  const others = pageWarnings.filter((text) => {
    return !SANDBOX_NOTICE.test(text);
  });

  expect(pageErrors).toEqual([]);
  expect(others).toEqual([]);
});
