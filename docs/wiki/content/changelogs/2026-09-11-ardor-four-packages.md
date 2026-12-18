---
title: ARDOR Ships as Four Packages
description: The frontend framework is four ARDOR packages behind an umbrella import, with the module augmentation targets, the IGNIS dependency and two small fixes.
packages: ['@venizia/ardor-admin', '@venizia/ardor', '@venizia/ardor-kernel', '@venizia/ardor-react']
---

# Changelog - 2026-09-11

## ARDOR Ships as Four Packages

<Badge type="tip" text="New Feature" />

**In one line.** ARDOR is four packages behind a single `@venizia/ardor` umbrella import.

## What changed

- **Four packages.** `@venizia/ardor-kernel` (isomorphic core), `@venizia/ardor-react` (React context and hooks) and `@venizia/ardor-admin` (react-admin adapter), all re-exported by `@venizia/ardor`.
- **Names.** The application classes are `AbstractArdorApplication`, `BaseArdorApplication`, `ArdorApplication` and `IArdorApplication`. The container is the inversion `Container` provided via IGNIS.
- **Module augmentation targets.** Augment the declaring package (`@venizia/ardor-react` or `@venizia/ardor-admin`), not the umbrella import.
- **IGNIS dependency.** ARDOR requires `@venizia/ignis-inversion` `>=0.2.0-7`.
- **Vietnamese messages.** `vietnameseMessages` now includes `ra.validation.unique`, required by `ra-core` 5.15.3.
- **Logger toggle fix.** `Logger.toggleDebug({ state: false })` now disables debug logging instead of toggling it.

## Usage

```ts
import {
  AbstractArdorApplication,
  BaseArdorApplication,
  ArdorApplication,
  type IArdorApplication,
  useInjectable,
  useTranslate,
} from '@venizia/ardor';

// The keys an application binds; `ITranslateKeys` is the app's own message-key type.
type TApplicationKeys = 'services.ProductApi' | 'services.OrderApi';
interface ITranslateKeys extends Record<'resources.product.name', unknown> {}

declare module '@venizia/ardor-react' {
  interface IUseInjectableKeysOverrides extends Record<TApplicationKeys, unknown> {}
}

declare module '@venizia/ardor-admin' {
  interface IUseTranslateKeysOverrides extends ITranslateKeys {}
}
```
