import { type Browser, chromium, firefox, webkit } from 'playwright-core';

/** The browser engine an e2e file drives, chosen by `E2E_ENGINE`: chrome (the default), chromium, msedge, firefox or webkit. */
export class E2EEngine {
  static readonly NAME = process.env.E2E_ENGINE ?? 'chrome';

  /** Whether the engine is Chromium based: only then Chrome's own counters (CDP) are available. */
  static get isChromium(): boolean {
    return E2EEngine.NAME !== 'firefox' && E2EEngine.NAME !== 'webkit';
  }

  /** Launches the engine; `profileDir` is a short folder, because Chrome aborts on a socket path past 107 characters. */
  static launch(opts: { profileDir: string }): Promise<Browser> {
    const env = { ...process.env, TMPDIR: opts.profileDir };

    switch (E2EEngine.NAME) {
      case 'firefox': {
        return firefox.launch({ headless: true });
      }
      case 'webkit': {
        return webkit.launch({ headless: true });
      }
      case 'chromium': {
        return chromium.launch({ headless: true, env });
      }
      default: {
        return chromium.launch({
          headless: true,
          channel: E2EEngine.NAME === 'msedge' ? 'msedge' : 'chrome',
          env,
        });
      }
    }
  }
}
