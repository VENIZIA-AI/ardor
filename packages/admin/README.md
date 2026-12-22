<h1 align="center">
  <a href="https://ardor.venizia.ai/references/">
    <img src="https://ardor.venizia.ai/readme/ardor-admin.webp" alt="@venizia/ardor-admin - Connects react-admin to your REST API, your sign-in and your languages." width="100%">
  </a>
</h1>

[![npm](https://img.shields.io/npm/v/@venizia/ardor-admin.svg?style=flat-square&color=cb3837)](https://www.npmjs.com/package/@venizia/ardor-admin) [![License: MIT](https://img.shields.io/badge/License-MIT-3DA639.svg?style=flat-square)](LICENSE.md) [![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6.svg?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

[react-admin](https://marmelab.com/react-admin/) draws lists and forms, but it does not know your
API, your sign-in or your languages. You write a data provider, an auth provider and an i18n provider
for it, and most of that code is the same in every project.

This package has them ready for an [ARDOR](https://ardor.venizia.ai) application. You give the options; you do not write
the providers.

> Building an admin console? Install
> [`@venizia/ardor`](https://www.npmjs.com/package/@venizia/ardor) instead: it includes this package.

## Install

```bash
bun add @venizia/ardor-admin \
  @venizia/ardor-kernel \
  @venizia/ardor-react \
  @venizia/ignis-inversion \
  @venizia/ignis-filter \
  @venizia/ignis-helpers \
  @venizia/ignis-kernel \
  @reduxjs/toolkit @tanstack/react-query \
  ra-core ra-i18n-polyglot \
  react react-dom react-redux \
  react-router-dom reflect-metadata
```

## A first look

An application says who it is. The providers are already bound:

```typescript
import {
  BaseArdorApplication,
} from '@venizia/ardor-admin';

export class Application extends BaseArdorApplication {
  getAppInfo() {
    return {
      name: 'seller',
      version: '1.0.0',
      description: 'Seller console',
    };
  }

  bindContext(): void {}
}
```

The address of the API and the sign-in paths come from a
[configuration class](https://ardor.venizia.ai/guides/core-concepts/configuration).

## What is in it

| Part | What it does |
|---|---|
| [Data](https://ardor.venizia.ai/references/data-provider) | `DefaultRestDataProvider` sends the calls of react-admin to a REST API. `CountRestDataProvider` asks for the total [in a request of its own](https://ardor.venizia.ai/extensions/count-provider) |
| [Sign-in](https://ardor.venizia.ai/references/auth-provider) | `DefaultAuthProvider`: sign in, sign out, renew the token |
| [Languages](https://ardor.venizia.ai/references/i18n) | `DefaultI18nProvider`, with English and Vietnamese messages |
| [The root component](https://ardor.venizia.ai/references/application#ardorapplication) | `ArdorApplication`: the admin, with everything from the container |
| [Features](https://ardor.venizia.ai/references/features) | `Feature`: a part of the admin in a package of its own, with its pages, menu and messages |
| [Hooks](https://ardor.venizia.ai/references/hooks/admin) | `useTranslate`, `useNotifyError`, `useMenuEntries`, `useDocumentTitle` and more |

To let TypeScript check your own message keys, see
[module augmentation](https://ardor.venizia.ai/best-practices/module-augmentation).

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
  <sub><code>@venizia/ardor-admin</code> is part of ARDOR, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
