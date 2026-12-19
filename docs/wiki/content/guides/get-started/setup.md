---
title: Set Up Your Environment
description: Install Bun, scaffold a Vite and React project, configure TypeScript for ARDOR decorators, and verify the build.
---

# Set Up Your Environment

This page prepares a project for an ARDOR admin that you write by hand: Bun, a Vite project with React and TypeScript, ARDOR and its peers, and the TypeScript options for decorators. To skip it, [create a project](create-a-project): one VULCAN command generates the project already set up.

## Requirements

| Tool | Version | Why |
|---|---|---|
| **Bun** | 1.5 or newer | Installs dependencies and runs builds and type checks. |
| **Vite** | 8.3.7 or newer | Builds the app. The `react-ts` template installs it. |
| **TypeScript** | 6 | Type-checks the app. `@venizia/ardor` declares `^6.0.0`. |
| **Browser** | current | The packages target ES2025. |
| **REST API** | any | Serves data and sign-in: an IGNIS backend, or the stub API of the [Quickstart](./5-minute-quickstart). |

## Step 1: Install Bun

Install Bun on macOS, Linux or Windows Subsystem for Linux (WSL2):

```bash
curl -fsSL https://bun.sh/install | bash
```

Check the version:

```bash
bun --version
```

## Step 2: Create a Vite and React project

```bash
bun create vite my-admin --template react-ts
cd my-admin
```

## Step 3: Install ARDOR and its peers

> [!WARNING]
> 0.5.1 is a prerelease. Until it is the stable release, `bun add @venizia/ardor` installs 0.5.0, and so do the IGNIS packages. To get 0.5.1, add `@next` to ARDOR and to each IGNIS package, then run the commands below for the other packages:
>
> ```bash
> bun add @venizia/ardor@next @venizia/ignis-inversion@next @venizia/ignis-filter@next @venizia/ignis-kernel@next @venizia/ignis-helpers@next @venizia/ignis-connectors@next
> bun add -d @venizia/ignis-boot@next
> ```

```bash
bun add @venizia/ardor @venizia/ignis-inversion @venizia/ignis-filter @venizia/ignis-kernel @venizia/ignis-helpers @venizia/ignis-connectors ra-core ra-i18n-polyglot react react-dom react-redux @reduxjs/toolkit react-router-dom @tanstack/react-query reflect-metadata
bun add -d @venizia/ignis-boot typescript@^6
```

Everything after `@venizia/ardor` is a peer dependency, so your application decides the version of each. Two copies of React, `ra-core`, TanStack Query or an IGNIS package break React context and container resolution.

The `react-ts` template installs TypeScript 7, and `@venizia/ardor` declares 6: the last command pins `typescript@^6`.

Two of the peers you just installed are optional:

- `@venizia/ignis-connectors` is needed only for `@venizia/ardor/repository`.
- `@venizia/ignis-boot` is the build tool of [Auto boot](../core-concepts/auto-boot). It finds the decorated classes of your app, so you keep no list of them. Install it as a dev dependency.

`bun pm view @venizia/ardor@<version> peerDependencies` prints the IGNIS versions a release needs. The [changelogs](../../changelogs/) say what changed between releases.

### Declare every IGNIS package yourself

Declare each IGNIS package in every workspace package that uses ARDOR. Do not rely on the peer alone. A range such as `^0.5.0` never matches a prerelease such as `0.5.1-8`, so a package with no IGNIS dependency of its own can get a stable copy next to the prerelease the rest of the repository uses. Two copies of `@venizia/ignis-inversion` are two sets of types, and the build fails with `Type 'Application' is not assignable to type 'IContainer'`.

In a monorepo, put the versions in the root `workspaces.catalog` and write `"catalog:"` in each package.

To check a checkout, run the gate of the ARDOR repository against it. It walks the members of your root `workspaces` field and prints each package that resolves to two versions, with the workspace package that holds the older one. A version that `bun.lock` does not hold is marked `stale install`: the fix is a clean install, not a declaration.

```bash
bun <ardor-checkout>/scripts/release/release-gates.ts single-copy .
```

## Step 4: Configure TypeScript for decorators

`@venizia/ignis-inversion` needs legacy decorators and metadata reflection. Merge these options into the `compilerOptions` of `tsconfig.app.json`. The `react-ts` template sets `erasableSyntaxOnly: true`, which rejects the constructor parameter properties of ARDOR classes (`TS1294`), so the last option turns it off:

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

Your own files import each other as `#src/...`, for example `import { Application } from '#src/application'`. Declare the prefix once in `package.json`. Vite, Bun and `bun check` read it, so you need no alias and no `paths`:

```json
{
  "imports": {
    "#src/*.json": "./src/*.json",
    "#src/*": "./src/*.js"
  }
}
```

## Step 5: Verify your setup

The `react-ts` template builds with `tsc -b && vite build`. ARDOR type-checks with `bun check`, so set the `build` script to `vite build` and add a `typecheck` script:

```json
{
  "scripts": {
    "typecheck": "bun check --no-pretty -p tsconfig.app.json",
    "build": "vite build"
  }
}
```

Run both. `-p tsconfig.app.json` targets the file you edited in step 4. Each command must exit with code 0.

```bash
bun run typecheck
bun run build
```

Next: [Quickstart](./5-minute-quickstart).
