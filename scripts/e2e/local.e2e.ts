/**
 * The probe of a remote loaded by a local import (`load: () => import('./x')`) into an ARDOR admin app, in Chrome: the page
 * `examples/foreign-remote/local.html` holds a host and a remote that are both ARDOR admin apps with react-admin's hash router.
 * Each test records what it saw in `report`, printed at the end, and fails only when the page itself breaks.
 *
 * Needs `make build-all` first. Usage: make e2e-foreign
 */

import type { Subprocess } from 'bun';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, type CDPSession, chromium, type Page } from 'playwright-core';
import { E2EServers } from './servers.ts';

const { REMOTE_DIR, SERVER_TIMEOUT } = E2EServers;
const PAGE_URL = 'http://localhost:5174/local.html';
const WARMUP = 5;
const CYCLES = 20;
const TEST_TIMEOUT = 60_000;

const report: Record<string, unknown> = {};
const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let cdp: CDPSession;
let server: Subprocess | undefined;

const hash = (): Promise<string> => {
  return page.evaluate(() => {
    return window.location.hash;
  });
};

const openCharges = async (): Promise<void> => {
  await page.getByRole('link', { name: 'Charges' }).click();
  await page.getByRole('heading', { name: 'Charges (local remote)' }).waitFor();
};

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
      styles: document.querySelectorAll('style').length,
      scopes: document.querySelectorAll('[data-foreign-scope]').length,
    };
  });

  return { listeners: metric('JSEventListeners'), nodes: metric('Nodes'), ...dom };
};

beforeAll(async () => {
  const executablePath = process.env.CHROME_BIN;

  profileDir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'ardor-e2e-'));
  E2EServers.build({ cwd: REMOTE_DIR, label: 'remote' });

  const launched = await chromium.launch({
    executablePath,
    env: { ...process.env, TMPDIR: profileDir },
    channel: executablePath === undefined ? 'chrome' : undefined,
    headless: true,
  });

  browser = launched;
  page = await launched.newPage();
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      pageErrors.push(message.text());
    }
  });
  cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  server = await E2EServers.start({ cwd: REMOTE_DIR, args: ['preview'], url: PAGE_URL });
}, SERVER_TIMEOUT);

afterAll(async () => {
  // oxlint-disable-next-line no-console
  console.log('LOCAL-PROBE-REPORT ' + JSON.stringify(report, null, 2));
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stop({ server });
  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

describe('a remote loaded by a local import', () => {
  test(
    'Q1 the remote opens under the hash, survives reload, Back and Forward',
    async () => {
      await page.goto(PAGE_URL);
      await page.getByTestId('host-home').waitFor();
      report.q1Start = await hash();

      const started = Date.now();

      await openCharges();
      report.q1ListHash = await hash();
      report.q1FirstRenderMs = Date.now() - started;

      await page.getByRole('link', { name: 'Charge 1' }).click();
      await page.getByRole('heading', { name: 'Charge 1 (local remote)' }).waitFor();
      report.q1ShowHash = await hash();

      await page.reload();
      report.q1ReloadHash = await hash();
      report.q1ReloadShowsRemote = await page
        .getByRole('heading', { name: 'Charge 1 (local remote)' })
        .waitFor({ timeout: 10_000 })
        .then(
          () => true,
          () => false,
        );

      await page.goBack();
      await page.waitForTimeout(500);
      report.q1BackHash = await hash();
      report.q1BackHeadings = await page.locator('h2').allTextContents();

      await page.goForward();
      await page.waitForTimeout(500);
      report.q1ForwardHash = await hash();
      report.q1ForwardHeadings = await page.locator('h2').allTextContents();

      expect(report.q1ListHash).toContain('/inventory/charge');
    },
    TEST_TIMEOUT,
  );

  test(
    'Q2 and Q7 styles, scopes and which application registered which class',
    async () => {
      await page.goto(PAGE_URL + '#/inventory/charge/charges');
      await page.getByRole('heading', { name: 'Charges (local remote)' }).waitFor();
      report.q2Dom = await measureOnce();
      report.q2ScopeAttribute = await page.evaluate(() => {
        return document.querySelectorAll('[data-foreign-scope]').length;
      });
      report.q7Host = await page.evaluate(() => {
        return Reflect.get(window, '__hostProbe');
      });
      report.q7Charge = await page.evaluate(() => {
        return Reflect.get(window, '__chargeProbe');
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'Q5 one React, and the bytes of the scripts the page loaded',
    async () => {
      report.q5Resources = await page.evaluate(() => {
        const entries = performance.getEntriesByType('resource').filter((entry) => {
          return entry.name.endsWith('.js') || entry.name.endsWith('.css');
        });

        return entries.map((entry) => {
          return {
            name: entry.name.split('/').pop(),
            bytes: Reflect.get(entry, 'encodedBodySize'),
          };
        });
      });
      report.q5ReactCopies = await page.evaluate(async () => {
        const urls = performance
          .getEntriesByType('resource')
          .map((entry) => {
            return entry.name;
          })
          .filter((name) => {
            return name.endsWith('.js');
          });
        let copies = 0;

        for (const url of urls) {
          const text = await (await fetch(url)).text();

          if (text.includes('react.transitional.element') || text.includes('react.element')) {
            copies += 1;
          }
        }

        return copies;
      });
    },
    TEST_TIMEOUT,
  );

  test(
    'Q6 open and close the remote ' + CYCLES + ' times',
    async () => {
      await page.goto(PAGE_URL + '#/');
      await page.getByTestId('host-home').waitFor();

      const cycle = async (): Promise<void> => {
        await openCharges();
        await page.evaluate(() => {
          window.location.hash = '#/';
        });
        await page.getByTestId('host-home').waitFor();
      };

      // The first cycles load the code and fill caches: the growth that counts is after them.
      for (let index = 0; index < WARMUP; index += 1) {
        await cycle();
      }

      const before = await measureOnce();

      for (let index = 0; index < CYCLES; index += 1) {
        await cycle();
      }

      const after = await measureOnce();

      report.q6 = {
        warmup: WARMUP,
        cycles: CYCLES,
        before,
        after,
        mounts: await page.evaluate(() => {
          return Reflect.get(Reflect.get(window, '__chargeProbe') ?? {}, 'mounts');
        }),
      };
    },
    TEST_TIMEOUT,
  );

  test('the page raised no error', () => {
    report.pageErrors = pageErrors;
    expect(pageErrors).toEqual([]);
  });
});
