<h1 align="center">
  <a href="https://ardor.venizia.ai/references/">
    <img src="https://ardor.venizia.ai/readme/ardor-kernel.webp" alt="@venizia/ardor-kernel - The core of ARDOR, with no React in it: container, network and runtime settings." width="100%">
  </a>
</h1>

[![npm](https://img.shields.io/npm/v/@venizia/ardor-kernel.svg?style=flat-square&color=cb3837)](https://www.npmjs.com/package/@venizia/ardor-kernel) [![License: MIT](https://img.shields.io/badge/License-MIT-3DA639.svg?style=flat-square)](LICENSE.md) [![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6.svg?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

Some code of an admin console has nothing to do with React: calling the API, keeping the token, reading
the settings of the server it runs on. Mixed into components, that code is hard to test and hard to
use again.

This package holds that part of [ARDOR](https://ardor.venizia.ai). It has no React and no react-admin in it, so a plain
TypeScript project can use it too.

> Building an admin console? Install
> [`@venizia/ardor`](https://www.npmjs.com/package/@venizia/ardor) instead: it includes this package.

## Install

```bash
bun add @venizia/ardor-kernel \
  @venizia/ignis-inversion \
  @venizia/ignis-filter \
  @venizia/ignis-helpers \
  @venizia/ignis-kernel \
  reflect-metadata
```

## A first look

One built app can run in every environment when it reads its settings at start:

```typescript
import { RuntimeConfig } from '@venizia/ardor-kernel';

const url = RuntimeConfig.get({
  key: 'VITE_API_URL',
  defaultValue: '/api',
});
```

`get` answers the value your server wrote into the page, or the default when there is none. See
[runtime config](https://ardor.venizia.ai/references/runtime-config).

## What is in it

| Part | What it does |
|---|---|
| [Application](https://ardor.venizia.ai/references/application) | `AbstractArdorApplication`: the container that builds your classes and hands them to each other |
| [Services](https://ardor.venizia.ai/best-practices/services) | `BaseService`, and the default services for sign-in and requests |
| [Decorators](https://ardor.venizia.ai/guides/core-concepts/dependency-injection) | `@service`, `@repository`, `@configuration`, `@provide`, `@inject` and more |
| [Network](https://ardor.venizia.ai/references/network) | Bodies, responses, and one token refresh for many failed requests |
| [Browser helpers](https://ardor.venizia.ai/references/browser-helpers) | `BrowserStorage`, `BrowserClipboard` and `BrowserFile` |
| [Binding keys](https://ardor.venizia.ai/references/binding-keys) | `CoreBindings` and `LocalStorageKeys`: the names of what the container holds |
| [Types](https://ardor.venizia.ai/references/types) | Options, request and response types |

Two more imports: `@venizia/ardor-kernel/repository` reads an API through
[repositories](https://ardor.venizia.ai/references/repository) and needs `@venizia/ignis-connectors`;
`@venizia/ardor-kernel/testing` has [fakes of browser APIs](https://ardor.venizia.ai/references/testing) for your tests.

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
  <sub><code>@venizia/ardor-kernel</code> is part of ARDOR, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
