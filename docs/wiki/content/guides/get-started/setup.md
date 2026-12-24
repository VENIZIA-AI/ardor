---
title: Set Up Your Environment
description: Install Bun, scaffold a Vite and React project, configure TypeScript for ARDOR decorators, and verify the build.
---

# Set Up Your Environment

Prepare a Vite + React + TypeScript project for ARDOR by hand. To skip manual setup, use [Create a project](create-a-project).

## Requirements

| Tool | Version | Why |
|---|---|---|
| **Bun** | 1.5 or newer | Installs dependencies, runs builds, and type-checks. |
| **Vite** | 8.3.7 or newer | Bundles the app. |
| **TypeScript** | `^7.1.2` | Type-checks the app. |
| **Browser** | current | Packages target ES2025. |
| **REST API** | any | Serves data and sign-in (an IGNIS API or the [Quickstart](./5-minute-quickstart) stub). |

## 1. Install Bun and create a Vite app

```bash
curl -fsSL https://bun.sh/install | bash
bun create vite my-admin --template react-ts
cd my-admin
```

## 2. Install ARDOR and its peers

These commands use `@next` for `0.5.2` (prerelease). Without `@next`, Bun installs stable `0.5.1`, which expects TypeScript 6.

```bash
bun add @venizia/ardor@next @venizia/ignis-inversion@next @venizia/ignis-filter@next @venizia/ignis-kernel@next @venizia/ignis-helpers@next @venizia/ignis-connectors@next ra-core ra-i18n-polyglot react react-dom react-redux @reduxjs/toolkit react-router-dom @tanstack/react-query reflect-metadata
bun add -d @venizia/ignis-boot@next typescript@^7.1.2
```

Every package after `@venizia/ardor` is a peer dependency. Duplicate copies of React, `ra-core`, TanStack Query, or an IGNIS package break context and container resolution.

Optional peers:

- `@venizia/ignis-connectors`: needed only for `@venizia/ardor/repository`.
- `@venizia/ignis-boot`: build-time scanner for [Auto boot](../core-concepts/auto-boot).

Run `bun pm view @venizia/ardor@<version> peerDependencies` to check required IGNIS ranges.

### Declare every IGNIS package yourself

Declare every IGNIS package in every workspace package that uses ARDOR. A range like `^0.5.0` does not match prereleases like `0.5.1-8`, which can pull in a second copy of `@venizia/ignis-inversion` and fail with `Type 'Application' is not assignable to type 'IContainer'`.

In a monorepo, pin versions in the root `workspaces.catalog` and reference `"catalog:"` in each package. Verify a single copy across workspaces with:

```bash
bun <ardor-checkout>/scripts/release/release-gates.ts single-copy .
```

## 3. Configure TypeScript and imports

Merge these options into `tsconfig.app.json`. `erasableSyntaxOnly: false` is required because the Vite template enables it, which rejects ARDOR's constructor parameter properties (`TS1294`):

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "useDefineForClassFields": false,
    "erasableSyntaxOnly": false
  }
}
```

Declare `#src/*` in `package.json` so Vite, Bun, and `bun check` share one import alias:

```json
{
  "imports": {
    "#src/*.json": "./src/*.json",
    "#src/*": "./src/*.js"
  }
}
```

## 4. Verify your setup

Update `scripts` in `package.json`:

```json
{
  "scripts": {
    "typecheck": "bun check --no-pretty",
    "build": "vite build"
  }
}
```

Run `bun run typecheck && bun run build`, then continue to the [Quickstart](./5-minute-quickstart).
