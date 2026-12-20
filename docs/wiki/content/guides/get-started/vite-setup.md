---
title: Vite setup
description: What an ARDOR app needs in its Vite 8 config (the chunk order flag the preset sets, and buildInfoFile, which writes build-info.json for an About page).
---

# Vite setup

An ARDOR app builds with Vite 8.3.7 or newer. The `vite.config.mts` of the preset already has what the first two sections describe. Read this page if your app wrote its own config, or if you want the `buildInfoFile` plugin (`@venizia/ardor/vite`), which the preset does not use.

## Run modules in the order they import each other

Rolldown can run a split-off chunk before the module it depends on. Say a dependency injection package needs `Reflect.getMetadata` as it is evaluated, and `reflect-metadata` sits in another chunk. The production build then fails in the browser with `Reflect.getMetadata is not a function`, while `vite dev` works.

Turn on `output.strictExecutionOrder`, as the preset does:

```ts
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
        // ...your codeSplitting groups
      },
    },
  },
});
```

### What the flag costs

The flag wraps modules in runtime helpers and can duplicate shared code. The bundle grows, and the more chunks the app has, the more it grows.

| App | Size cost of the flag |
|---|---|
| The Quickstart app with a `react` and a `vendor` group, 4 chunks | about 3% more JavaScript, gzipped |
| Six admin apps, 33 to 2,000 chunks | 3% to 13% more JavaScript, gzipped |
| The same six apps, first screen | 3% to 5% more gzip for four of them |

Measured once per app: a development-mode build, loaded once in headless Chromium. The two apps with about 2,000 chunks paid about 20% more on the first screen. All six apps booted without a module-order error with the flag off, so for them it is a guard that costs size, not a fix.

### Decide for your app

The preset keeps the flag on, because a new app cannot tell why a production-only failure points at a library. For an app that has grown, decide with a measurement:

1. Build twice, with the flag on and off, and compare the size of `dist` (raw and gzip) and the number of chunks.
2. Open the built app (`vite preview`, not `vite dev`) in a browser and read the console.
3. Turn the flag off only if the built app boots clean and a check of the built app runs in CI. A later import can change how chunks are shared and bring the failure back.

To avoid the size cost, make sure `reflect-metadata` loads before each module that needs it, for example with a Vite `transform` hook that adds `import 'reflect-metadata'` at the top of the files of the DI package. ARDOR has not tested this. Measure it on your app.

## The preset has no `vendor` group

The `codeSplitting` of the preset has one group, `react` (React, its DOM renderer and the scheduler). A group that takes every module under `node_modules` into one chunk makes the first screen load the libraries of rare lazy routes.

Measured on the six admin apps above:

| Shape of the `vendor` group | First screen, gzip | Largest chunk |
|---|---|---|
| All of `node_modules` | +11% to +119% against the app's own config | 1.6 to 6.7 MB |
| `minShareCount: 2` | +56% to +80% on the two largest apps | 3.7 to 4.7 MB |
| `minShareCount: 2, entriesAware: true` | +5% on the two largest apps | about 1.9 MB |
| none, the `react` group only | +4.3% on the two largest apps | 2.1 to 2.6 MB |

With a catch-all group, the two apps that use `vite-plugin-pwa` failed to build: the chunk was over the 5 MB precache limit. Production builds, the login page only, one run per cell. The last two rows cover the two largest apps only; on the other four apps, `minShareCount: 2` added 7% to 18% to the first screen. Boot was not checked again for the last two rows. Raising `workbox.maximumFileSizeToCacheInBytes` lets the build pass but leaves the chunk as large.

To cache vendor code across a deploy, add a group after `react` in your own config:

```ts
// build.rolldownOptions.output of the vite.config.mts
export const output = {
  codeSplitting: {
    groups: [
      { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
      { name: 'vendor', test: /node_modules/, minShareCount: 2, entriesAware: true },
    ],
  },
};
```

Without the group, the third-party modules that the entry imports sit in the entry chunk with your code, so a deploy that changes your code makes the browser fetch them again. The cost of that lost cache was not measured. On the two largest apps, the opt-in above cost 16 to 20 more requests on the first screen.

The flag and the groups are separate choices: the flag orders modules, and the groups decide the chunk shapes. Measure what the first screen loads in a real browser, with `vite preview`.

## Write build-info.json for an About page

`buildInfoFile` from `@venizia/ardor/vite` emits `build-info.json` into the build and serves it on the dev server:

```ts
import { buildInfoFile } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [buildInfoFile()],
});
```

It needs `@venizia/ignis-boot` (the resolver of the build stamp) and `vite` installed; both are optional peers of `@venizia/ardor`, and the preset already has them.

### What the file holds

The shape is `IBuildInfoFile`, exported by `@venizia/ardor` for the browser code that reads the file:

- **`service`, `version`**: `name` and `version` of the app's `package.json`. The version comes first from `APP_ENV_BUILD_VERSION`, `APP_BUILD_VERSION`, `CI_COMMIT_TAG` or `GITHUB_REF_NAME`.
- **`commit`**: the first of `APP_ENV_BUILD_COMMIT_TAG`, `APP_BUILD_COMMIT`, `CI_COMMIT_SHA`, `GITHUB_SHA`, `COMMIT_SHA`, cut to 12 characters; else `git rev-parse`.
- **`branch`**: the first of `APP_BUILD_BRANCH`, `CI_COMMIT_REF_NAME`, `GITHUB_REF_NAME`, `BRANCH_NAME`; else git.
- **`builtAt`**: `APP_ENV_BUILD_DATE` or `APP_BUILD_DATE`; else the time of the build.
- **`frameworks`**: the installed version of every dependency of the app whose name starts with `@venizia/`, sorted by name.

The text is the same for the same input: the keys keep one order and the file ends with a newline. The preset's Dockerfile passes `APP_BUILD_COMMIT` and `APP_BUILD_BRANCH`, so an image build needs no git.

> [!WARNING]
> The file is public: every visitor can read it. It tells them the app's version, the commit, the branch name and the versions of the framework packages. The values are copied as the pipeline wrote them, so never put a secret in a variable named above.

### Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `root` | `string` | the folder Vite runs in | The app folder, where `package.json` is. |
| `fileName` | `string` | `'build-info.json'` | The path under the output folder and under the dev server's base. |

The `fileName` path is relative and never contains `..`; the plugin refuses anything else when it is created.

A build and the dev server both go on when no commit is found: the field is `unspecified`. The dev server answers on the file's path under its `base`, with `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`, and resolves the file once, so restart it after an install. A build resolves it once per run, so under `vite build --watch` each rebuild writes its own commit and `builtAt`.

### Read it in the app

`NativeFetcher` throws on non-2xx responses by default and requires `baseURL` to be an absolute URL or start with `/` (not `'./'`). Narrow the JSON before you use it: `response.json()` returns `any`, which is a claim and not a check. `readBuildInfo` takes the base of the app (`import.meta.env.BASE_URL`), so the file is found when the app is not at the root:

```ts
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
  const fetcher = new NativeFetcher({ name: 'buildInfo', baseURL: opts.baseURL });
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

Call it as `readBuildInfo({ baseURL: import.meta.env.BASE_URL })`. An About page shows `version`, `commit` and `builtAt`, and the `frameworks` list when you read that field the same way; it reads the file at run time, so one image still serves every environment.

## Next steps

- [Create a project](./create-a-project): the generated app and its image, which passes the build variables.
- [Setup](./setup): the TypeScript options an ARDOR app needs.
