import type { Subprocess } from 'bun';
import { join, resolve } from 'node:path';

/** The folders, ports and Vite servers the foreign e2e files share. */
export class E2EServers {
  static readonly ROOT = resolve(import.meta.dir, '..', '..');
  static readonly HOST_DIR = join(E2EServers.ROOT, 'examples', 'foreign-host');
  static readonly REMOTE_DIR = join(E2EServers.ROOT, 'examples', 'foreign-remote');
  static readonly VUE_DIR = join(E2EServers.ROOT, 'examples', 'foreign-vue-remote');
  static readonly SVELTE_DIR = join(E2EServers.ROOT, 'examples', 'foreign-svelte-remote');
  static readonly PREACT_DIR = join(E2EServers.ROOT, 'examples', 'foreign-preact-remote');
  static readonly NEXT_DIR = join(E2EServers.ROOT, 'examples', 'foreign-next-app');
  static readonly SAME_BUILD_DIR = join(E2EServers.ROOT, 'examples', 'foreign-same-build');
  static readonly SAME_BUILD_URL = 'http://localhost:5179/';
  static readonly NEXT_URL = 'http://localhost:5178/';
  static readonly HOST_URL = 'http://localhost:5173/';
  static readonly MANIFEST_URL = 'http://localhost:5174/mf-manifest.json';
  static readonly VUE_MANIFEST_URL = 'http://localhost:5175/mf-manifest.json';
  static readonly SVELTE_MANIFEST_URL = 'http://localhost:5176/mf-manifest.json';
  static readonly PREACT_MANIFEST_URL = 'http://localhost:5177/mf-manifest.json';
  static readonly SERVER_TIMEOUT = 120_000;

  private static readonly CONFIG = ['--config', '.configs/builders/vite.config.ts'];
  private static readonly running = new Set<Subprocess>();

  // @module-federation/vite returns no plugins under NODE_ENV=test, which bun test sets: the servers get none.
  private static readonly childEnv = (() => {
    const env = { ...process.env };

    delete env.NODE_ENV;
    // Next.js sends usage data unless told not to.
    env.NEXT_TELEMETRY_DISABLED = '1';

    return env;
  })();

  /** Connection errors of a server that is starting: nothing listens yet, or it closes the socket before it answers. */
  private static readonly notUpCodes = ['ECONNREFUSED', 'ECONNRESET'];

  /** Whether `url` answers 200, or one of `accepts` when given; a refused or reset connection is "not up yet", any other failure is thrown. */
  static async answers(opts: { url: string; accepts?: number[] }): Promise<boolean> {
    try {
      const response = await fetch(opts.url);

      return opts.accepts ? opts.accepts.includes(response.status) : response.ok;
    } catch (error) {
      if (E2EServers.notUpCodes.includes(String(Reflect.get(Object(error), 'code')))) {
        return false;
      }

      throw error;
    }
  }

  /** Polls `check` until it holds; fails after `timeoutMs`, or at once when the watched server has exited. */
  static async waitUntil(opts: {
    label: string;
    check: () => Promise<boolean>;
    server?: Subprocess;
    timeoutMs?: number;
  }): Promise<void> {
    const deadline = Date.now() + (opts.timeoutMs ?? E2EServers.SERVER_TIMEOUT);

    while (Date.now() < deadline) {
      if (opts.server?.exitCode !== undefined && opts.server.exitCode !== null) {
        throw new Error(
          `[e2e] the server exited with ${opts.server.exitCode} before ${opts.label}`,
        );
      }

      const isReady = await opts.check();

      if (isReady) {
        return;
      }

      await Bun.sleep(100);
    }

    throw new Error(`[e2e] timed out waiting for ${opts.label}`);
  }

  static vite(opts: { cwd: string; args: string[] }): string[] {
    return [join(opts.cwd, 'node_modules', '.bin', 'vite'), ...opts.args, ...E2EServers.CONFIG];
  }

  /** The command of a Next.js app: `next build`, or `next start` on the port of `NEXT_URL`. */
  static next(opts: { cwd: string; args: string[] }): string[] {
    return [join(opts.cwd, 'node_modules', '.bin', 'next'), ...opts.args];
  }

  /** Runs `vite build` (or the `command` given) in a folder and throws with its stderr when it fails. */
  static build(opts: { cwd: string; label: string; command?: string[] }): void {
    const built = Bun.spawnSync(
      opts.command ?? E2EServers.vite({ cwd: opts.cwd, args: ['build'] }),
      {
        cwd: opts.cwd,
        env: E2EServers.childEnv,
        stdout: 'ignore',
        stderr: 'pipe',
      },
    );

    if (built.exitCode !== 0) {
      throw new Error(`[e2e] the ${opts.label} build failed: ${built.stderr.toString()}`);
    }
  }

  /** Starts a Vite server (or the `command` given) on a port that must be free, and waits until `url` answers 200 (or a status of `accepts`). */
  static async start(opts: {
    cwd: string;
    args: string[];
    url: string;
    command?: string[];
    accepts?: number[];
  }): Promise<Subprocess> {
    const isTaken = await E2EServers.answers({ url: opts.url, accepts: opts.accepts });

    if (isTaken) {
      throw new Error(`[e2e] ${opts.url} already answers: stop what runs on that port first`);
    }

    const server = Bun.spawn(opts.command ?? E2EServers.vite(opts), {
      cwd: opts.cwd,
      env: E2EServers.childEnv,
      stdout: 'ignore',
      stderr: 'inherit',
    });

    E2EServers.running.add(server);
    await E2EServers.waitUntil({
      label: opts.url,
      server,
      check: () => {
        return E2EServers.answers({ url: opts.url, accepts: opts.accepts });
      },
    });

    return server;
  }

  static async stop(opts: { server: Subprocess | undefined }): Promise<void> {
    if (!opts.server) {
      return;
    }

    opts.server.kill();
    await opts.server.exited;
    E2EServers.running.delete(opts.server);
  }

  static async stopAll(): Promise<void> {
    for (const server of E2EServers.running) {
      await E2EServers.stop({ server });
    }
  }
}
