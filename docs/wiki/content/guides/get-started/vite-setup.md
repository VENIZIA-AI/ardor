---
title: Vite setup
description: Vite 8 configuration for ARDOR apps, including module execution order, chunk splitting, and buildInfoFile.
---

# Vite setup

ARDOR builds with Vite 8.3.7 or newer. The preset's `vite.config.mts` already applies the first two sections. Read this page if you maintain a custom config or want the `buildInfoFile` plugin (`@venizia/ardor/vite`).

## Run modules in import order

Rolldown can evaluate a split chunk before its dependency. If a DI package calls `Reflect.getMetadata` before `reflect-metadata` runs, production builds fail with `Reflect.getMetadata is not a function` while `vite dev` works.

Enable `output.strictExecutionOrder`:

```ts
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
      },
    },
  },
});
```

### Cost and decision

`strictExecutionOrder` wraps modules in runtime helpers and increases bundle size:

| App | Size cost (gzip) |
|---|---|
| Quickstart app with `react` and `vendor` groups (4 chunks) | ~3% more JS |
| Six admin apps (33 to 2,000 chunks) | 3% to 13% more JS (first screen: 3% to 5% on four apps, ~20% on two apps with ~2,000 chunks) |

Measurements come from single dev-mode runs in headless Chromium; all six apps booted without ordering errors with the flag off. Keep the flag on by default. Turn it off only if you build twice, verify `vite preview` in a real browser, and run a built-app boot check in CI.

## The preset has no `vendor` group

The preset defines one `codeSplitting` group for `react` (`react`, `react-dom`, `scheduler`). A catch-all `vendor` group pulls libraries from rare lazy routes into the initial load:

| `vendor` group shape | First screen (gzip) | Largest chunk |
|---|---|---|
| All of `node_modules` | +11% to +119% | 1.6 to 6.7 MB |
| `minShareCount: 2` | +56% to +80% (two largest apps) | 3.7 to 4.7 MB |
| `minShareCount: 2, entriesAware: true` | +5% (two largest apps) | ~1.9 MB |
| None (`react` group only) | +4.3% (two largest apps) | 2.1 to 2.6 MB |

With a catch-all group, apps using `vite-plugin-pwa` failed to build because the chunk exceeded the 5 MB precache limit.

To cache shared third-party modules across deploys, opt into an `entriesAware` group after `react` (on the two largest measured apps, this added 16 to 20 first-screen requests):

```ts
export const output = {
  codeSplitting: {
    groups: [
      { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
      { name: 'vendor', test: /node_modules/, minShareCount: 2, entriesAware: true },
    ],
  },
};
```

## Write build-info.json for an About page

`buildInfoFile` (`@venizia/ardor/vite`) emits `build-info.json` on build and serves it on the dev server. It requires the optional peers `@venizia/ignis-boot` and `vite`:

```ts
import { buildInfoFile } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [buildInfoFile()],
});
```

### What the file holds

The JSON matches `IBuildInfoFile` from `@venizia/ardor` with deterministic key ordering and a trailing newline:

- **`service`, `version`**: `package.json` `name` and `version`. `version` checks `APP_ENV_BUILD_VERSION`, `APP_BUILD_VERSION`, `CI_COMMIT_TAG`, `GITHUB_REF_NAME` first.
- **`commit`**: first of `APP_ENV_BUILD_COMMIT_TAG`, `APP_BUILD_COMMIT`, `CI_COMMIT_SHA`, `GITHUB_SHA`, `COMMIT_SHA` (truncated to 12 chars), else `git rev-parse`.
- **`branch`**: first of `APP_BUILD_BRANCH`, `CI_COMMIT_REF_NAME`, `GITHUB_REF_NAME`, `BRANCH_NAME`, else git.
- **`builtAt`**: `APP_ENV_BUILD_DATE` or `APP_BUILD_DATE`, else build timestamp.
- **`frameworks`**: sorted map of installed `@venizia/*` `dependencies` and `devDependencies` versions.

Missing fields read `'unspecified'`. The preset Dockerfile passes `APP_BUILD_COMMIT` and `APP_BUILD_BRANCH` so builds need no `.git`.

> [!WARNING]
> This file is public. Every visitor can read your app version, commit, branch, and `@venizia/*` package versions. Never store secrets in the environment variables listed above.

### Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `root` | `string` | `process.cwd()` | App folder containing `package.json`. |
| `fileName` | `string` | `'build-info.json'` | Relative output path (leading `/` and `..` segments are rejected). |

The dev server responds at `${server.config.base}${fileName}` with `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`. It resolves once per dev server run (restart after installing packages) and resets on each `vite build` / watch rebuild.

### Read it in the app

`NativeFetcher` throws on non-2xx responses and requires `baseURL` to be absolute or start with `/`. Pass a timeout via `defaults.timeout`, and validate the parsed JSON because `response.json()` returns `any`:

```ts
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { NativeFetcher } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';

const BUILD_INFO_PATH = 'build-info.json';

export interface IBuildInfoView {
  version: string;
  commit: string;
  builtAt: string;
}

const readText = (opts: { source: object; key: string }): string => {
  const value: unknown = Reflect.get(opts.source, opts.key);

  if (typeof value !== 'string') {
    throw getError({
      message: `[buildInfo] The field '${opts.key}' of ${BUILD_INFO_PATH} is not a string`,
    });
  }

  return value;
};

export const readBuildInfo = async (opts: { baseURL: string }): Promise<IBuildInfoView> => {
  const fetcher = new NativeFetcher({
    name: 'buildInfo',
    baseURL: opts.baseURL,
    defaults: { timeout: { value: 5, unit: DurationUnits.SECOND } },
  });
  const response = await fetcher.get({ url: BUILD_INFO_PATH });
  const body: unknown = await response.json();

  if (typeof body !== 'object' || body === null) {
    throw getError({ message: `[buildInfo] ${BUILD_INFO_PATH} is not a JSON object` });
  }

  return {
    version: readText({ source: body, key: 'version' }),
    commit: readText({ source: body, key: 'commit' }),
    builtAt: readText({ source: body, key: 'builtAt' }),
  };
};
```

Call `readBuildInfo({ baseURL: import.meta.env.BASE_URL })` so it works when the app is not served at `/`.

## Next steps

- [Create a project](./create-a-project)
- [Setup](./setup)
