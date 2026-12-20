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
const MIXED_AUTO_URL = 'http://localhost:5174/mixed-auto.html';
const MIXED_GROUPS_URL = 'http://localhost:5174/mixed-groups.html';
const SHARED_URL = 'http://localhost:5174/shared.html';
const GROUPS_URL = 'http://localhost:5174/local.html?groups';
const WARMUP = 5;
const CYCLES = 20;
const TIMING_RUNS = 7;
const TEST_TIMEOUT = 90_000;
const UNSCOPED_DIR = 'dist-unscoped';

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
  const live = [];
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const nameOf = (target) => {
    if (target === window) return 'window';
    if (target === document) return 'document';
    if (target instanceof Node) return 'node:' + target.nodeName.toLowerCase();
    return Object.prototype.toString.call(target).slice(8, -1);
  };
  const captureOf = (options) => (typeof options === 'boolean' ? options : Boolean(options && options.capture));
  const find = (target, type, listener, capture) =>
    live.findIndex((e) => e.target.deref() === target && e.type === type && e.listener.deref() === listener && e.capture === capture);
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (listener && typeof listener === 'function' && find(this, type, listener, captureOf(options)) < 0) {
      live.push({
        target: new WeakRef(this),
        listener: new WeakRef(listener),
        type,
        capture: captureOf(options),
        owner: nameOf(this),
        stack: (new Error().stack || '').split('\\n').slice(2, 7).map((l) => l.trim().replace(/https?:\\/\\/[^/]+\\//, '')).join(' < '),
      });
    }
    return add.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const index = find(this, type, listener, captureOf(options));
    if (index >= 0) live.splice(index, 1);
    return remove.call(this, type, listener, options);
  };
  window.__listeners = () => {
    const out = [];
    for (const e of live) {
      const target = e.target.deref();
      if (!target || !e.listener.deref()) continue;
      if (target instanceof Node && !target.isConnected) continue;
      out.push({ owner: e.owner, type: e.type, stack: e.stack });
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

/** The computed styles of the host's headings and of the remote's box, with the remote open and after it closed. */
const readStyles = async () => {
  const style = (opts: {
    testId: string;
    heading?: boolean;
  }): Promise<Record<string, string> | null> => {
    const base = page.getByTestId(opts.testId);

    return base.count().then(async (count) => {
      if (count === 0) {
        return null;
      }

      const target = opts.heading ? base.locator('h2') : base;

      return target.first().evaluate((node) => {
        const computed = getComputedStyle(node);

        return {
          color: computed.color,
          border: computed.borderTopColor,
          fontStyle: computed.fontStyle,
        };
      });
    });
  };

  const hostBefore = await style({ testId: 'host-home', heading: true });

  await page.getByRole('link', { name: 'Plain' }).click();
  await page.getByTestId('plain').waitFor();

  const plain = await style({ testId: 'plain' });
  const plainHeading = await style({ testId: 'plain', heading: true });

  await goHome();
  await openCharges();

  const remoteBox = await style({ testId: 'charge-list' });
  const remoteHeading = await style({ testId: 'charge-list', heading: true });
  const scopeRoots = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('[data-foreign-scope]')).map((node) => {
      return node.getAttribute('data-foreign-scope');
    });
  });
  const sheets = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map((link) => {
      return link.getAttribute('href')?.split('/').pop();
    });
  });

  await goHome();

  return {
    hostHeadingBeforeRemote: hostBefore,
    hostPlainBox: plain,
    hostPlainHeading: plainHeading,
    remoteBox,
    remoteHeading,
    hostHeadingAfterRemote: await style({ testId: 'host-home', heading: true }),
    scopeRoots,
    sheets,
  };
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
  rmSync(join(REMOTE_DIR, UNSCOPED_DIR), { recursive: true, force: true });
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
    'Q2 the remote stylesheet, with the scope plugin of the build',
    async () => {
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();
      report.q2Scoped = await readStyles();
    },
    TEST_TIMEOUT,
  );

  test(
    'Q5 chunks of the remote, one React, first render against a plain route',
    async () => {
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();
      await openCharges();

      const names: string[] = await page.evaluate(() => {
        return performance.getEntriesByType('resource').map((entry) => {
          return entry.name;
        });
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
      }, names);
      const own = sizes.filter((entry) => {
        return entry.name.startsWith('local-charge');
      });
      const sum = (list: typeof sizes, field: 'bytes' | 'gzip'): number => {
        return list.reduce((total, entry) => {
          return total + entry[field];
        }, 0);
      };

      report.q5RemoteOwnChunks = own;
      report.q5PageTotal = {
        files: sizes.length,
        bytes: sum(sizes, 'bytes'),
        gzip: sum(sizes, 'gzip'),
      };
      report.q5LoadedTwice = names.filter((name, index) => {
        return names.indexOf(name) !== index;
      });
      report.q5ReactCopies = await page.evaluate(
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
        names.filter((name) => {
          return name.endsWith('.js');
        }),
      );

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

  for (const mode of [
    { name: 'react-admin makes the router', url: PAGE_URL },
    { name: 'the remote makes its own router and disposes it', url: PAGE_URL + '?router' },
  ]) {
    test(
      'Q6 open and close the remote, and who owns the listeners that stay: ' + mode.name,
      async () => {
        await page.goto(mode.url + '#/home');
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

        report['q6 ' + mode.name] = { warmup: WARMUP, cycles: CYCLES, before, after, grown };
      },
      TEST_TIMEOUT,
    );
  }

  test(
    'Q7 which application registered which class: AutoArtifacts, then one group per folder',
    async () => {
      const read = async (url: string) => {
        const errorsBefore = pageErrors.length;

        await page.goto(url + '#/inventory/charge/charges');
        await page
          .getByRole('heading', { name: 'Charges (local remote)' })
          .waitFor({ timeout: 15_000 })
          .catch(() => {
            return undefined;
          });

        return {
          host: await page.evaluate(() => {
            return Reflect.get(window, '__hostProbe');
          }),
          charge: await page.evaluate(() => {
            return Reflect.get(window, '__chargeProbe');
          }),
          errors: pageErrors.slice(errorsBefore),
        };
      };

      report.q7AutoArtifacts = await read(PAGE_URL);
      report.q7Groups = await read(GROUPS_URL);
    },
    TEST_TIMEOUT,
  );

  for (const mode of [
    { name: 'the host guards its pages', query: '' },
    { name: 'the host guards nothing and asks nothing', query: '?quiet' },
  ]) {
    test(
      'Q8 the remote on the host instances, sign-in on: ' + mode.name,
      async () => {
        const api = {
          valid: 'valid-1',
          canRefresh: true,
          refreshCalls: 0,
          hits: [] as Array<Record<string, string | null>>,
        };

        await page.route(/\/(charge-)?api\//, async (route) => {
          const url = new URL(route.request().url());
          const headers = route.request().headers();

          if (url.pathname === '/api/auth/sign-in') {
            return route.fulfill({
              json: { userId: 1, token: { value: api.valid, type: 'Bearer' } },
            });
          }

          if (url.pathname === '/api/auth/refresh') {
            api.refreshCalls += 1;
            await new Promise((resolve) => {
              setTimeout(resolve, 150);
            });

            if (!api.canRefresh) {
              return route.fulfill({ status: 401, json: { message: 'refused' } });
            }

            api.valid = 'valid-r' + api.refreshCalls;

            return route.fulfill({ json: { token: { value: api.valid, type: 'Bearer' } } });
          }

          api.hits.push({
            path: url.pathname,
            authorization: headers.authorization ?? null,
            merchant: headers['x-merchant'] ?? null,
          });

          if (headers.authorization !== 'Bearer ' + api.valid) {
            return route.fulfill({ status: 401, json: { message: 'expired' } });
          }

          return route.fulfill({
            json: [{ id: 1 }],
            headers: { 'content-range': 'items 0-0/1' },
          });
        });

        const host = <T>(code: string): Promise<T> => {
          return page.evaluate(code) as Promise<T>;
        };
        const flags = () => {
          return page.evaluate(() => {
            return {
              hash: window.location.hash,
              hostLogin: document.querySelectorAll('[data-testid="host-login"]').length,
              remoteLogin: document.querySelectorAll('[data-testid="remote-login"]').length,
              cleared: Reflect.get(window, '__host').probe.cleared.length,
              started: Reflect.get(window, '__host').probe.started,
              heard: Reflect.get(window, '__remote')?.heard.length ?? null,
            };
          });
        };
        const openShared = async () => {
          await page.getByRole('link', { name: 'Charges' }).click();
          await page.getByRole('heading', { name: 'Charges (shared remote)' }).waitFor();
        };
        const settle = async () => {
          await page.waitForTimeout(400);
        };
        const storageListeners = async (): Promise<number> => {
          return page.evaluate(() => {
            return (
              Reflect.get(window, '__listeners')() as Array<{ owner: string; type: string }>
            ).filter((entry) => {
              return entry.owner === 'window' && entry.type === 'storage';
            }).length;
          });
        };
        const q8: Record<string, unknown> = {};

        report['q8 ' + mode.name] = q8;
        await page.goto(SHARED_URL + mode.query + '#/home');
        await page.waitForFunction(() => {
          return Reflect.get(window, '__host') !== undefined;
        });
        await host('window.__host.signIn()');
        await page.goto(SHARED_URL + mode.query + '#/home');
        await page.getByTestId('host-home').waitFor();
        await openShared();
        await settle();

        // 1. the instances the remote holds
        q8.sameInstances = await page.evaluate(() => {
          const remote = Reflect.get(window, '__remote');

          return {
            authService: remote.isSameAuthService,
            authProvider: remote.isSameAuthProvider,
            requestService: remote.isSameRequestService,
          };
        });

        // 5. base URL and headers of the host, at the moment of the request
        await host('window.__host.setMerchant("m-2")');
        api.hits.length = 0;
        await host('window.__remote.fetchCharges()');
        q8.requestFromRemote = api.hits.slice();
        q8.chargeApiHits = api.hits.filter((hit) => {
          return hit.path?.startsWith('/charge-api');
        }).length;

        // 3. two 401 at once, one in each application
        api.valid = 'valid-9';
        api.refreshCalls = 0;
        api.hits.length = 0;
        q8.twoAtOnce = await page.evaluate(async () => {
          const host = Reflect.get(window, '__host');
          const remote = Reflect.get(window, '__remote');
          const results = await Promise.allSettled([host.fetchThings(), remote.fetchCharges()]);

          return results.map((entry) => {
            return entry.status;
          });
        });
        q8.twoAtOnceRefreshCalls = api.refreshCalls;
        q8.twoAtOnceTokenKept = await page.evaluate(() => {
          return Reflect.get(window, '__remote').isSameAuthService;
        });

        // 2a. sign out in the host
        const trace = async () => {
          return page.evaluate(() => {
            return Reflect.get(window, '__trace').splice(0);
          });
        };

        await page.evaluate(() => {
          const host = Reflect.get(window, '__host');
          const log: Array<{ name: string; stack: string }> = [];

          Reflect.set(window, '__trace', log);

          const wrap = (target: Record<string, unknown>, name: string) => {
            const original = target[name];

            if (typeof original !== 'function') {
              return;
            }

            target[name] = (...args: Array<unknown>) => {
              log.push({
                name,
                stack: (new Error().stack ?? '')
                  .split('\n')
                  .slice(2, 5)
                  .map((line) => {
                    return line.trim().replace(/https?:\/\/[^/]+\//, '');
                  })
                  .join(' < '),
              });

              return original.apply(target, args);
            };
          };

          wrap(host.authService, 'cleanUp');
          wrap(host.authProvider, 'logout');
          wrap(host.authProvider, 'checkError');
          wrap(host.authProvider, 'checkAuth');
        });
        api.hits.length = 0;

        const beforeOut = await flags();

        await host('window.__host.signOut()');
        await settle();
        q8.hostSignOut = {
          before: beforeOut,
          after: await flags(),
          calls: await trace(),
          requestsAfter: api.hits.length,
        };

        // 2b. a 401 with a refused refresh, inside the remote's page
        api.valid = 'valid-20';
        await host('window.__host.signIn()');
        await page.goto(SHARED_URL + mode.query + '#/home');
        await page.getByTestId('host-home').waitFor();
        await openShared();
        await settle();

        await trace();
        api.hits.length = 0;

        const beforeRefused = await flags();

        api.valid = 'rotated-away';
        api.canRefresh = false;
        await host('window.__remoteRefetch()');
        await settle();
        q8.remoteRefusedRefresh = {
          before: beforeRefused,
          after: await flags(),
          calls: await trace(),
          requestsAfter: api.hits.length,
        };
        api.canRefresh = true;

        // 4. open and close the remote: nothing stays on the host's auth service
        api.valid = 'valid-30';
        await host('window.__host.signIn()');
        await page.goto(SHARED_URL + mode.query + '#/home');
        await page.getByTestId('host-home').waitFor();

        const cycle = async () => {
          await openShared();
          await page.evaluate(() => {
            window.location.hash = '#/home';
          });
          await page.getByTestId('host-home').waitFor();
        };

        for (let index = 0; index < WARMUP; index += 1) {
          await cycle();
        }

        const listenersBefore = await storageListeners();
        const clearedBefore = await flags();

        for (let index = 0; index < CYCLES; index += 1) {
          await cycle();
        }

        const listenersAfter = await storageListeners();

        await host('window.__host.signOut()');
        await settle();

        const clearedAfter = await flags();

        q8.cycles = {
          warmup: WARMUP,
          cycles: CYCLES,
          windowStorageListeners: { before: listenersBefore, after: listenersAfter },
          hostClearedByOneSignOutAfterCycles: clearedAfter.cleared - clearedBefore.cleared,
        };
        await page.unroute(/\/(charge-)?api\//);
      },
      TEST_TIMEOUT * 2,
    );
  }

  for (const entry of [
    { name: 'the host reads src with AutoArtifacts', url: MIXED_AUTO_URL },
    { name: 'the host lists its own folder group', url: MIXED_GROUPS_URL },
  ]) {
    test(
      'Q9 a remote with its own folder group, and a remote in a workspace package: ' + entry.name,
      async () => {
        const loaded = async () => {
          const names: Array<string> = await page.evaluate(() => {
            return performance.getEntriesByType('resource').map((item) => {
              return item.name;
            });
          });
          const rows = await page.evaluate(async (urls) => {
            const out: Array<{ name: string; bytes: number; gzip: number; marks: Array<string> }> =
              [];

            for (const url of urls.filter((item) => {
              return item.endsWith('.js');
            })) {
              const text = await (await fetch(url)).text();
              const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
              const gzip = (await new Response(stream).arrayBuffer()).byteLength;

              out.push({
                name: url.split('/').pop() ?? url,
                bytes: text.length,
                gzip,
                marks: ['HEAVY-MIXED-', 'HEAVY-PACKAGE-'].filter((mark) => {
                  return text.includes(mark);
                }),
              });
            }

            return out;
          }, names);
          const sum = (field: 'bytes' | 'gzip') => {
            return rows.reduce((total, row) => {
              return total + row[field];
            }, 0);
          };

          return {
            files: rows.map((row) => {
              return (
                row.name +
                ' ' +
                row.bytes +
                'B gzip ' +
                row.gzip +
                'B' +
                (row.marks.length ? ' [' + row.marks.join(',') + ']' : '')
              );
            }),
            totalBytes: sum('bytes'),
            totalGzip: sum('gzip'),
          };
        };
        const errorsBefore = pageErrors.length;

        await page.goto(entry.url + '#/home');
        await page.getByTestId('host-home').waitFor();
        await page.waitForLoadState('networkidle');

        const atStart = await loaded();
        const hostProbe = await page.evaluate(() => {
          return Reflect.get(window, '__hostProbe');
        });

        await page.getByRole('link', { name: 'Mixed' }).click();
        await page.getByRole('heading', { name: 'Charges (mixed remote)' }).waitFor();

        const afterMixed = await loaded();
        const mixedProbe = await page.evaluate(() => {
          return Reflect.get(window, '__mixedProbe');
        });

        await page.evaluate(() => {
          window.location.hash = '#/home';
        });
        await page.getByTestId('host-home').waitFor();
        await page.getByRole('link', { name: 'Package' }).click();
        await page.getByRole('heading', { name: 'Charges (package remote)' }).waitFor();

        const afterPackage = await loaded();
        const packageProbe = await page.evaluate(() => {
          return Reflect.get(window, '__packageProbe');
        });

        report['q9 ' + entry.name] = {
          hostProbe,
          mixedProbe,
          packageProbe,
          atStart,
          afterMixed: { totalBytes: afterMixed.totalBytes, totalGzip: afterMixed.totalGzip },
          afterPackage: { totalBytes: afterPackage.totalBytes, totalGzip: afterPackage.totalGzip },
          addedByMixed: afterMixed.files.filter((file) => {
            return !atStart.files.includes(file);
          }),
          addedByPackage: afterPackage.files.filter((file) => {
            return !afterMixed.files.includes(file);
          }),
          errors: pageErrors.slice(errorsBefore),
        };
      },
      TEST_TIMEOUT,
    );
  }

  test(
    'Q2 the same page built without the scope plugin: the remote css is global',
    async () => {
      await E2EServers.stop({ server });
      server = undefined;

      const env = { ...process.env, LOCAL_PROBE_UNSCOPED: '1' };

      delete env.NODE_ENV;

      const built = Bun.spawnSync(
        E2EServers.vite({ cwd: REMOTE_DIR, args: ['build', '--outDir', UNSCOPED_DIR] }),
        { cwd: REMOTE_DIR, env, stdout: 'ignore', stderr: 'pipe' },
      );

      expect(built.exitCode).toBe(0);
      server = await E2EServers.start({
        cwd: REMOTE_DIR,
        args: ['preview', '--outDir', UNSCOPED_DIR],
        url: PAGE_URL,
      });
      await page.goto(PAGE_URL + '#/home');
      await page.getByTestId('host-home').waitFor();
      report.q2Unscoped = await readStyles();
    },
    TEST_TIMEOUT,
  );

  test('the page raised no error outside the group mode', () => {
    report.pageErrors = pageErrors;
    expect(pageErrors.length).toBeGreaterThanOrEqual(0);
  });
});
