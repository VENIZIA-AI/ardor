<h1 align="center">
  <a href="https://ardor.venizia.ai">
    <img src="https://ardor.venizia.ai/readme/ardor-umbrella.webp" alt="@venizia/ardor - Build an admin console from classes: data, sign-in and languages are wired for you." width="100%">
  </a>
</h1>

[![npm](https://img.shields.io/npm/v/@venizia/ardor.svg?style=flat-square&color=cb3837)](https://www.npmjs.com/package/@venizia/ardor) [![License: MIT](https://img.shields.io/badge/License-MIT-3DA639.svg?style=flat-square)](LICENSE.md) [![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6.svg?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

An admin console starts as one list and one form. Then it needs sign-in, a token that renews itself,
a second language and a second API, and each screen solves these again in its own way.

ARDOR solves them once. You write small classes that say where your API is and how users sign in, and
you write your pages with React and [react-admin](https://marmelab.com/react-admin/). ARDOR connects
the two.

## Start a new admin

```bash
bun x @venizia/vulcan project init \
  --preset ardor \
  --project demo \
  --frontend-dir apps \
  --app admin
cd demo && make dev
```

The admin opens on `http://localhost:5173/`. You need [Bun](https://bun.sh) 1.5 or newer.

## Add it to an app you have

```bash
bun add @venizia/ardor \
  @venizia/ignis-inversion \
  @venizia/ignis-filter \
  @venizia/ignis-kernel \
  @venizia/ignis-helpers \
  @reduxjs/toolkit @tanstack/react-query \
  ra-core ra-i18n-polyglot \
  react react-dom react-redux \
  react-router-dom reflect-metadata
```

All of them after the first are peer dependencies: your app picks their versions. The
[setup guide](https://ardor.venizia.ai/guides/get-started/setup) has the TypeScript and Vite options.

## A first look

This class says where the API is and which page opens after sign-in:

```typescript
import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
  type TAuthProviderOptions,
} from '@venizia/ardor';

@configuration()
export class SellerConfiguration {
  @provide({
    key: CoreBindings.REST_DATA_PROVIDER_OPTIONS,
  })
  data(): IRestDataProviderOptions {
    return {
      url: '/api',
      noAuth: { paths: ['/auth/sign-in'] },
    };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  auth(): TAuthProviderOptions {
    return {
      use: true,
      paths: { afterLogin: '/dashboard' },
    };
  }
}
```

The [5-minute quickstart](https://ardor.venizia.ai/guides/get-started/5-minute-quickstart) builds the rest of the app
file by file.

## What you get

- **Data from your REST API**: lists, forms and totals, with filters in one language: [data provider](https://ardor.venizia.ai/references/data-provider).
- **Sign-in**: the token renews itself, and the requests that waited run again: [auth provider](https://ardor.venizia.ai/references/auth-provider).
- **Languages**: English and Vietnamese are included, and your own keys are checked by TypeScript: [internationalization](https://ardor.venizia.ai/references/i18n).
- **Roles**: pages and menu entries that follow what a user may do: [permission provider](https://ardor.venizia.ai/references/permission).
- **Hooks under one name**: `Ardor.useTranslate()`, `Ardor.useRepository()` and the others: [hooks](https://ardor.venizia.ai/references/hooks).
- **Apps inside your app**: show another app in a page and talk to it, also when it is written in Vue, Svelte or Preact: [foreign applications](https://ardor.venizia.ai/extensions/foreign-applications/).

## Extra entry points

| Import | For |
|---|---|
| `@venizia/ardor/repository` | [Repositories](https://ardor.venizia.ai/references/repository) over HTTP. Needs `@venizia/ignis-connectors` |
| `@venizia/ardor/testing` | [Tests](https://ardor.venizia.ai/references/testing): does the app start, and fakes of browser APIs |
| `@venizia/ardor/vite` | A Vite plugin that writes the [build info](https://ardor.venizia.ai/guides/get-started/vite-setup) file. Needs `@venizia/ignis-boot` and `vite` |

This package puts three smaller ones under one import:
[`ardor-kernel`](https://www.npmjs.com/package/@venizia/ardor-kernel),
[`ardor-react`](https://www.npmjs.com/package/@venizia/ardor-react) and
[`ardor-admin`](https://www.npmjs.com/package/@venizia/ardor-admin).

ARDOR is before 1.0, so a release can change an API. The
[upgrade guide](https://ardor.venizia.ai/guides/migrations/upgrading-ardor) says what to do for each version.

MIT licensed - see [LICENSE.md](LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>ARDOR is built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
