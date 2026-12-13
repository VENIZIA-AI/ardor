/**
 * Waiting for a published package to be installable.
 *
 * `npm view <pkg>@next version` reads the packument, and the packument is listed minutes before the
 * tarball answers: `bun install` on the version fails with a 404 in that window. A git record of a
 * release chain (the tag) must mean installable, so the chain waits for the tarball itself, not for
 * the dist-tag, once after every package is published.
 */

const REGISTRY = 'https://registry.npmjs.org';

type TFetch = (url: string, init?: { method?: string }) => Promise<{ ok: boolean; status: number }>;

/** `https://registry.npmjs.org/@scope/name/-/name-1.2.3.tgz`: the file is named by the unscoped name. */
const tarballUrl = (opts: { packageName: string; version: string }): string => {
  const unscoped = opts.packageName.split('/').pop() ?? opts.packageName;

  return `${REGISTRY}/${opts.packageName}/-/${unscoped}-${opts.version}.tgz`;
};

/**
 * Polls the tarball until it answers 2xx. A 404 and a network error both mean "not yet": the
 * registry is eventually consistent, and a dropped connection says nothing about the package.
 * The CDN keeps a 404 for 300 s, so each poll has its own query string; the plain URL, which an
 * install asks for, is checked once the poll answers. Fifteen minutes by default.
 */
const waitForTarball = async (opts: {
  packageName: string;
  version: string;
  fetchFn?: TFetch;
  sleepFn?: (ms: number) => Promise<void>;
  intervalMs?: number;
  attempts?: number;
}): Promise<void> => {
  const {
    packageName,
    version,
    fetchFn = fetch,
    sleepFn = (ms) => Bun.sleep(ms),
    intervalMs = 5_000,
    attempts = 180,
  } = opts;

  const url = tarballUrl({ packageName, version });
  let lastFailure = 'none';

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const probe = await fetchFn(`${url}?t=${attempt}`, { method: 'HEAD' });

      if (probe.ok) {
        const plain = await fetchFn(url, { method: 'HEAD' });

        if (plain.ok) {
          return;
        }
      }
    } catch (error) {
      lastFailure = String(error);
    }

    if (attempt < attempts) {
      await sleepFn(intervalMs);
    }
  }

  throw new Error(
    `${packageName}@${version} is listed on the registry, but its tarball still does not answer 200 after ${Math.round((attempts * intervalMs) / 60_000)} minutes (${url}; last network failure: ${lastFailure}). The next package would fail its clean install; check the registry before dispatching it.`,
  );
};

/** How often a run that waits is reported again: every thirty polls, five minutes at the default interval. */
const WAITING_REPORT_EVERY = 30;

/**
 * Polls a run until it completes and returns its conclusion. A run that waits (queued behind another
 * release, or held by a protected environment) is waited for as long as it waits: there is no deadline.
 * The first poll of the wait and every thirty polls after it are reported, so the operator sees what
 * the driver is waiting for.
 */
const waitForCompletion = async (opts: {
  runId: string;
  readRun: (opts: { runId: string }) => Promise<{ status: string; conclusion: string }>;
  sleepFn?: (ms: number) => Promise<void>;
  intervalMs?: number;
  onWaiting?: (opts: { runId: string; polls: number }) => void;
}): Promise<string> => {
  const { runId, readRun, sleepFn = (ms) => Bun.sleep(ms), intervalMs = 10_000, onWaiting } = opts;

  let waitingPolls = 0;

  for (;;) {
    const { status, conclusion } = await readRun({ runId });

    if (status === 'completed') {
      return conclusion;
    }

    if (status === 'waiting') {
      waitingPolls += 1;

      if ((waitingPolls - 1) % WAITING_REPORT_EVERY === 0) {
        onWaiting?.({ runId, polls: waitingPolls });
      }
    } else {
      waitingPolls = 0;
    }

    await sleepFn(intervalMs);
  }
};

export { tarballUrl, waitForCompletion, waitForTarball };
