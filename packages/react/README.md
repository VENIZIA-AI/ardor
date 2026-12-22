<h1 align="center">
  <a href="https://ardor.venizia.ai/references/hooks">
    <img src="https://ardor.venizia.ai/readme/ardor-react.webp" alt="@venizia/ardor-react - React hooks that read your services, and hooks for everyday screens." width="100%">
  </a>
</h1>

[![npm](https://img.shields.io/npm/v/@venizia/ardor-react.svg?style=flat-square&color=cb3837)](https://www.npmjs.com/package/@venizia/ardor-react) [![License: MIT](https://img.shields.io/badge/License-MIT-3DA639.svg?style=flat-square)](LICENSE.md) [![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6.svg?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

A React component often needs something that is not its own: a service, a repository, a logger. Passing
them down through props fills every component in between with things it does not use.

This package lets a component ask the [ARDOR](https://ardor.venizia.ai) application for them with a hook. It also has
hooks for common screen work: wait until typing stops, save a draft, confirm, copy. It has no
react-admin in it.

> Building an admin console? Install
> [`@venizia/ardor`](https://www.npmjs.com/package/@venizia/ardor) instead: it includes this package.

## Install

```bash
bun add @venizia/ardor-react \
  @venizia/ardor-kernel \
  @venizia/ignis-inversion \
  @venizia/ignis-filter \
  @venizia/ignis-helpers \
  @venizia/ignis-kernel \
  react react-redux reflect-metadata
```

`@reduxjs/toolkit` is optional: only the types of `DispatchHook` use it.

## A first look

```tsx
import { useService } from '@venizia/ardor-react';

import { PriceService } from './price.service';

export const Total = () => {
  const prices = useService({ target: PriceService });

  return <strong>{prices.total()}</strong>;
};
```

`PriceService` is a class of yours. The application makes it once, and each component gets the same one.

## What is in it

| For | Hooks |
|---|---|
| [Your classes](https://ardor.venizia.ai/references/hooks/container) | `useService`, `useRepository`, `useProvider`, `useInjectable` and more |
| [Redux](https://ardor.venizia.ai/references/hooks/container#redux) | `DispatchHook.create` and `SelectorHook.create`, typed with your store |
| [Editing](https://ardor.venizia.ai/references/hooks/editing) | `useDebounce`, `useAutosave`, `useConfirm`, `useBeforeUnload`, `useCopyToClipboard` |
| [Stored values](https://ardor.venizia.ai/references/hooks/stored-state) | `useStoredState`: state that is still there after a reload |
| [Size and network](https://ardor.venizia.ai/references/hooks/browser) | `useElementSize`, `useMediaQuery`, `useBreakpoint`, `useOnlineStatus` and more |

A value of your own can have a typed key, so the hook knows its type:
[module augmentation and typed keys](https://ardor.venizia.ai/best-practices/module-augmentation).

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
  <sub><code>@venizia/ardor-react</code> is part of ARDOR, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
