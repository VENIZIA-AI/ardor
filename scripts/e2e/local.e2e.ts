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
const GROUPS_URL = 'http://localhost:5174/local.html?groups';
const WARMUP = 5;
const CYCLES = 20;
const TIMING_RUNS = 7;
const TEST_TIMEOUT = 90_000;

const report: Record<string, unknown> = {};
const pageErrors: string[] = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let cdp: CDPSession;
let server: Subprocess | undefined;

/** Runs before the page's own code: records every live listener with where it was added from. */
const TRACKER = `
(() => {
  const live = new Map();
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const nameOf = (target) => {
    if (target === window) return 'window';
    if (target === document) return 'document';
    if (target instanceof Node) return 'node:' + target.nodeName.toLowerCase();
    return Object.prototype.toString.call(target).slice(8, -1);
  };
  const keyOf = (target, type, listener, options) => {
    const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
    return { target, type, listener, capture };
  };
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (listener) {
      const bucket = live.get(this) || [];
      const entry = keyOf(this, type, listener, options);
      if (!bucket.some((e) => e.type === type && e.listener === listener && e.capture === entry.capture)) {
        entry.owner = nameOf(this);
        entry.stack = (new Error().stack || '').split('\\n').slice(2, 7).map((l) => l.trim().replace(/https?:\\/\\/[^/]+\\//, '')).join(' < ');
        bucket.push(entry);
        live.set(this, bucket);
      }
    }
    return add.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const bucket = live.get(this);
    if (bucket) {
      const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
      const index = bucket.findIndex((e) => e.type === type && e.listener === listener && e.capture === capture);
      if (index >= 0) bucket.splice(index, 1);
    }
    return remove.call(this, type, listener, options);
  };
  window.__listeners = () => {
    const out = [];
    for (const [target, bucket] of live) {
      if (target instanceof Node && !target.isConnected) continue;
      for (const e of bucket) out.push({ owner: e.owner, type: e.type, stack: e.stack });
    }
    return out;
  };
})();
`;

const hash = (): Promise<string> => {
  return page.evaluate(() => {
    return window.location.hash;
  });
};

const openCharges = async (): Promise<void> => {
  await page.getByRole('link', { name: 'Charges' }).click();
  await page.getByRole('heading', { name: 'Charges (local remote)' }).waitFor();
};

const goHome = async (): Promise<void> => {
  await page.evaluate(() => {
    window.location.hash = '#/home';
  });
  await page.getByTestId('host-home').waitFor();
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

const groupListeners = async (): Promise<Record<string, { count: number; stack: string }>> => {
  return page.evaluate(() => {
    const list: Array<{ owner: string; type: string; stack: string }> = Reflect.get(
      window,
      '__listeners',
    )();
    const grouped: Record<string, { count: number; stack: string }> = {};

    for (const entry of list) {
      const key = entry.owner + ' ' + entry.type;
      const current = grouped[key] ?? { count: 0, stack: entry.stack };

      current.count += 1;
      grouped[key] = current;
    }

    return grouped;
  });
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => {
    return a - b;
  });

  return sorted[Math.floor(sorted.length / 2)] ?? 0;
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
  await page.addInitScript(TRACKER);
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

      await openCharges();
      report.q1ListHash = await hash();

      await page.getByRole('link', { name: 'Charge 1' }).click();
      await page.getByRole('heading', { name: 'Charge 1 (local remote)' }).waitFor();
      report.q1ShowHash = await hash();

      await page.reload();
      report.q1ReloadHash = await hash();
      report.q1ReloadShowsRemote = await page
        .getByRole('heading', { name: 'Charge 1 (local remote)' })
        .waitFor({ timeout: 10_000 })
        .then(
          () => {
            return true;
          },
          () => {
            return false;
          },
        );

      await page.goBack();
      await page.waitForTimeout(500);
      report.q1BackHash = await hash();
      report.q1BackHeadings = await page.locator('h2').allTextContents();

      await page.goForward();
      await page.waitForTimeout(500);
      report.q1ForwardHash = await hash();
      report.q1ForwardHeadings = await page.locator('h2').allTextContents();

      // A link of the remote to the host, and the host's own link into the remote after it was closed.
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();
      report.q1HostHeadingBefore = await page
        .getByTestId('host-home')
        .locator('h2')
        .evaluate((node) => {
          return getComputedStyle(node).fontStyle;
        });
      await openCharges();
      await goHome();
      report.q1HostHeadingAfterRemote = await page
        .getByTestId('host-home')
        .locator('h2')
        .evaluate((node) => {
          return getComputedStyle(node).fontStyle;
        });

      expect(report.q1ListHash).toContain('/inventory/charge');
    },
    TEST_TIMEOUT,
  );

  test(
    'Q2 the remote stylesheet: loaded, scoped or leaking',
    async () => {
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();

      const before = await measureOnce();

      await openCharges();

      const after = await measureOnce();

      report.q2 = {
        before,
        after,
        remoteBox: await page.getByTestId('charge-list').evaluate((node) => {
          const style = getComputedStyle(node);

          return { color: style.color, border: style.borderTopColor };
        }),
        remoteHeadingStyle: await page
          .getByRole('heading', { name: 'Charges (local remote)' })
          .evaluate((node) => {
            return getComputedStyle(node).fontStyle;
          }),
        hostHeadingStyleWhileOpen: await page.getByTestId('host-home').count(),
        sheets: await page.evaluate(() => {
          return Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map((link) => {
            return link.getAttribute('href')?.split('/').pop();
          });
        }),
        scopeRoots: await page.evaluate(() => {
          return Array.from(document.querySelectorAll('[data-foreign-scope]')).map((node) => {
            return node.getAttribute('data-foreign-scope');
          });
        }),
      };
    },
    TEST_TIMEOUT,
  );

  test(
    'Q5 chunks of the remote, what it loads again, one React, first render against a plain route',
    async () => {
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();

      const names = (): Promise<string[]> => {
        return page.evaluate(() => {
          return performance.getEntriesByType('resource').map((entry) => {
            return entry.name;
          });
        });
      };
      const hostLoaded = await names();

      await openCharges();

      const afterRemote = await names();
      const added = afterRemote.filter((name) => {
        return !hostLoaded.includes(name);
      });
      const sizes = await page.evaluate(async (urls) => {
        const out: Array<{ name: string; bytes: number; gzip: number }> = [];

        for (const url of urls) {
          const response = await fetch(url);
          const buffer = await response.arrayBuffer();
          const stream = new Blob([buffer]).stream().pipeThrough(new CompressionStream('gzip'));
          const gzip = (await new Response(stream).arrayBuffer()).byteLength;

          out.push({ name: url.split('/').pop() ?? url, bytes: buffer.byteLength, gzip });
        }

        return out;
      }, added);
      const reactCopies = await page.evaluate(
        async (urls) => {
          let copies = 0;

          for (const url of urls) {
            const text = await (await fetch(url)).text();

            if (text.includes('react.transitional.element')) {
              copies += 1;
            }
          }

          return copies;
        },
        afterRemote.filter((name) => {
          return name.endsWith('.js');
        }),
      );

      report.q5Added = sizes;
      report.q5AddedTotal = sizes.reduce((sum, entry) => {
        return sum + entry.bytes;
      }, 0);
      report.q5AddedGzipTotal = sizes.reduce((sum, entry) => {
        return sum + entry.gzip;
      }, 0);
      report.q5ReactCopies = reactCopies;
      report.q5ReloadedFromHost = afterRemote.filter((name, index) => {
        return afterRemote.indexOf(name) !== index;
      });

      const remoteTimes: number[] = [];
      const plainTimes: number[] = [];

      for (let run = 0; run < TIMING_RUNS; run += 1) {
        await goHome();

        const startedPlain = Date.now();

        await page.getByRole('link', { name: 'Plain' }).click();
        await page.getByRole('heading', { name: 'Charges (plain route)' }).waitFor();
        plainTimes.push(Date.now() - startedPlain);
        await goHome();

        const startedRemote = Date.now();

        await openCharges();
        remoteTimes.push(Date.now() - startedRemote);
      }

      report.q5PlainMs = { median: median(plainTimes), runs: plainTimes };
      report.q5RemoteMs = { median: median(remoteTimes), runs: remoteTimes };
    },
    TEST_TIMEOUT,
  );

  test(
    'Q6 open and close the remote, and who owns the listeners that stay',
    async () => {
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();

      const cycle = async (): Promise<void> => {
        await openCharges();
        await goHome();
      };

      for (let index = 0; index < WARMUP; index += 1) {
        await cycle();
      }

      const before = await measureOnce();
      const listenersBefore = await groupListeners();

      for (let index = 0; index < CYCLES; index += 1) {
        await cycle();
      }

      const after = await measureOnce();
      const listenersAfter = await groupListeners();
      const grown: Record<string, { before: number; after: number; stack: string }> = {};

      for (const [key, value] of Object.entries(listenersAfter)) {
        const was = listenersBefore[key]?.count ?? 0;

        if (value.count !== was) {
          grown[key] = { before: was, after: value.count, stack: value.stack };
        }
      }

      report.q6 = {
        warmup: WARMUP,
        cycles: CYCLES,
        before,
        after,
        grown,
        mounts: await page.evaluate(() => {
          return Reflect.get(Reflect.get(window, '__chargeProbe') ?? {}, 'mounts');
        }),
      };
    },
    TEST_TIMEOUT,
  );

  test(
    'Q7 which application registered which class: AutoArtifacts, then one group per folder',
    async () => {
      const read = async (url: string) => {
        await page.goto(url + '#/inventory/charge/charges');
        await page.getByRole('heading', { name: 'Charges (local remote)' }).waitFor();

        return {
          host: await page.evaluate(() => {
            return Reflect.get(window, '__hostProbe');
          }),
          charge: await page.evaluate(() => {
            return Reflect.get(window, '__chargeProbe');
          }),
        };
      };

      report.q7AutoArtifacts = await read(PAGE_URL);
      report.q7Groups = await read(GROUPS_URL);
    },
    TEST_TIMEOUT,
  );

  test('the page raised no error', () => {
    report.pageErrors = pageErrors;
    expect(pageErrors).toEqual([]);
  });
});
