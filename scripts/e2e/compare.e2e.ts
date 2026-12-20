/**
 * The probe of one small slice in three forms inside one host (`examples/foreign-compare`): a feature with a lazy page in a
 * workspace package, a local remote in the host's own `src`, and a remote in its own workspace package. It records what the first
 * load holds and what loads when the slice opens, then runs the declared contract of the two remotes against a mock API.
 * Each test records in `report`, printed at the end; nothing here is a gate.
 *
 * Needs `make build-all` first. Usage: make e2e-foreign
 */

import type { Subprocess } from 'bun';
import { afterAll, beforeAll, describe, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright-core';
import { E2EServers } from './servers.ts';

const { ROOT, SERVER_TIMEOUT } = E2EServers;
const COMPARE_DIR = join(ROOT, 'examples', 'foreign-compare');
const BASE_URL = 'http://localhost:5180/';
const TEST_TIMEOUT = 90_000;
const MARKS = ['HEAVY-FEATURE-', 'HEAVY-LOCAL-', 'HEAVY-PACKAGE-'];

const report: Record<string, unknown> = {};
const pageErrors: Array<string> = [];
let browser: Browser | undefined;
let profileDir: string | undefined;
let page: Page;
let server: Subprocess | undefined;

beforeAll(async () => {
  const executablePath = process.env.CHROME_BIN;

  profileDir = mkdtempSync(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'ardor-e2e-'));
  E2EServers.build({ cwd: COMPARE_DIR, label: 'compare' });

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
  server = await E2EServers.start({
    cwd: COMPARE_DIR,
    args: ['preview'],
    url: BASE_URL + 'base.html',
  });
}, SERVER_TIMEOUT);

afterAll(async () => {
  // oxlint-disable-next-line no-console
  console.log('COMPARE-PROBE-REPORT ' + JSON.stringify(report, null, 2));
  await browser?.close();

  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true });
  }

  await E2EServers.stop({ server });
  await E2EServers.stopAll();
}, SERVER_TIMEOUT);

/** The scripts the page loaded so far: size, gzip size and which slice markers each holds. */
const loaded = async () => {
  const names: Array<string> = await page.evaluate(() => {
    return performance.getEntriesByType('resource').map((item) => {
      return item.name;
    });
  });

  const rows = await page.evaluate(
    async (input) => {
      const out: Array<{ name: string; bytes: number; gzip: number; marks: Array<string> }> = [];

      for (const url of input.urls.filter((item) => {
        return item.endsWith('.js');
      })) {
        const text = await (await fetch(url)).text();
        const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
        const gzip = (await new Response(stream).arrayBuffer()).byteLength;

        out.push({
          name: url.split('/').pop() ?? url,
          bytes: text.length,
          gzip,
          marks: input.marks.filter((mark) => {
            return text.includes(mark);
          }),
        });
      }

      return out;
    },
    { urls: names, marks: MARKS },
  );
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

describe('one slice in three forms', () => {
  for (const entry of [
    { name: 'base', heading: undefined },
    { name: 'feature', heading: 'Charges (feature)' },
    { name: 'local', heading: 'Charges (local remote)' },
    { name: 'local-auto', heading: 'Charges (local remote)' },
    { name: 'package', heading: 'Charges (package remote)' },
  ]) {
    test(
      'first load and opening: ' + entry.name,
      async () => {
        const errorsBefore = pageErrors.length;

        await page.goto(BASE_URL + entry.name + '.html#/home');

        try {
          await page.getByTestId('host-home').waitFor({ timeout: 10_000 });
        } catch {
          const scripts: Array<string> = await page.evaluate(() => {
            return performance
              .getEntriesByType('resource')
              .map((item) => {
                return item.name;
              })
              .filter((name) => {
                return name.endsWith('.js');
              });
          });
          const parsed = await page.evaluate(async (urls) => {
            const out: Array<string> = [];

            for (const url of urls) {
              out.push(
                url.split('/').pop() +
                  ': ' +
                  (await import(/* @vite-ignore */ url).then(
                    () => {
                      return 'ok';
                    },
                    (error: unknown) => {
                      return String(error);
                    },
                  )),
              );
            }

            return out;
          }, scripts);

          report['entry ' + entry.name] = {
            failed: 'the host page did not show',
            parsed,
            errors: pageErrors.slice(errorsBefore),
            body: (await page.locator('body').innerText()).slice(0, 300),
          };

          return;
        }

        await page.waitForLoadState('networkidle');

        const atStart = await loaded();
        const hostProbe = await page.evaluate(() => {
          return { hasHostService: Reflect.get(window, '__host').hasHostService };
        });
        let opened: unknown;

        if (entry.heading) {
          await page.getByRole('link', { name: 'Open' }).click();

          try {
            await page.getByRole('heading', { name: entry.heading }).waitFor({ timeout: 10_000 });
          } catch {
            report['entry ' + entry.name] = {
              failed: 'the slice did not show',
              hash: await page.evaluate(() => {
                return window.location.hash;
              }),
              errors: pageErrors.slice(errorsBefore),
              body: (await page.locator('body').innerText()).slice(0, 300),
            };

            return;
          }

          const after = await loaded();

          opened = {
            totalBytes: after.totalBytes,
            totalGzip: after.totalGzip,
            added: after.files.filter((file) => {
              return !atStart.files.includes(file);
            }),
            remoteProbe: await page.evaluate(() => {
              const probe = Reflect.get(window, '__remoteProbe');

              return probe ? { started: probe.started, hasService: probe.hasService } : null;
            }),
          };
        }

        report['entry ' + entry.name] = {
          hostProbe,
          atStart,
          opened,
          errors: pageErrors.slice(errorsBefore),
        };
      },
      TEST_TIMEOUT,
    );
  }

  for (const entry of ['local', 'package']) {
    test(
      'the declared contract of the ' +
        entry +
        ' remote: token, merchant header, refresh, sign-out',
      async () => {
        const api = {
          valid: 'valid-1',
          canRefresh: true,
          refreshCalls: 0,
          hits: [] as Array<Record<string, string | null>>,
        };

        await page.route(/\/api\//, async (route) => {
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
              setTimeout(resolve, 100);
            });

            if (!api.canRefresh) {
              return route.fulfill({ status: 401, json: { message: 'refused' } });
            }

            api.valid = 'valid-r' + api.refreshCalls;

            return route.fulfill({ json: { token: { value: api.valid, type: 'Bearer' } } });
          }

          api.hits.push({
            path: url.pathname,
            hasAuthorization: headers.authorization ? 'yes' : null,
            merchant: headers['x-merchant'] ?? null,
          });

          if (headers.authorization !== 'Bearer ' + api.valid) {
            return route.fulfill({ status: 401, json: { message: 'expired' } });
          }

          return route.fulfill({ json: [{ id: 1 }], headers: { 'content-range': 'items 0-0/1' } });
        });

        const result: Record<string, unknown> = {};

        report['contract ' + entry] = result;
        await page.goto(BASE_URL + entry + '.html#/home');
        await page.getByTestId('host-home').waitFor();
        await page.evaluate(() => {
          return Reflect.get(window, '__host').signIn();
        });
        await page.getByRole('link', { name: 'Open' }).click();
        await page.getByRole('heading', { name: /Charges \(/ }).waitFor();
        await page.evaluate(() => {
          Reflect.get(window, '__host').setMerchant('m-2');
        });
        api.hits.length = 0;
        result.okWithToken = await page.evaluate(() => {
          return Reflect.get(window, '__remoteProbe')
            .fetchCharges()
            .then(
              () => {
                return 'ok';
              },
              () => {
                return 'rejected';
              },
            );
        });
        result.request = api.hits.slice();

        // a stale token: the remote asks the host to refresh, once
        api.valid = 'valid-9';
        api.refreshCalls = 0;
        result.staleToken = await page.evaluate(() => {
          return Reflect.get(window, '__remoteProbe')
            .fetchCharges()
            .then(
              () => {
                return 'ok';
              },
              () => {
                return 'rejected';
              },
            );
        });
        result.refreshCalls = api.refreshCalls;

        // a refused refresh: the remote asks the host to sign out
        const authKeys = () => {
          return page.evaluate(() => {
            return Object.keys(localStorage).filter((key) => {
              return key.includes('auth');
            }).length;
          });
        };

        result.authKeysBefore = await authKeys();
        api.valid = 'valid-99';
        api.canRefresh = false;
        result.refusedRefresh = await page.evaluate(() => {
          return Reflect.get(window, '__remoteProbe')
            .fetchCharges()
            .then(
              () => {
                return 'ok';
              },
              () => {
                return 'rejected';
              },
            );
        });
        await page.waitForTimeout(300);
        result.authKeysAfter = await authKeys();
        await page.unroute(/\/api\//);
      },
      TEST_TIMEOUT,
    );
  }
});
