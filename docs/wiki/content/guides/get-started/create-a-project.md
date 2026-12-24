---
title: Create a Project
description: Scaffold a new ARDOR monorepo or add an admin application to an existing monorepo with VULCAN.
---

# Create a Project

Run `bun x @venizia/vulcan@next project init --preset ardor@next` to create a monorepo with an ARDOR admin, or `package add --preset ardor@next` inside an existing monorepo. Without `@next`, `--preset ardor` generates the stable 0.5.1 layout instead of what this page describes.

The generated app uses Vite, React, Tailwind CSS v4, shadcn components, the REST data provider, and i18n with sign-in disabled. It includes a Dockerfile for an unprivileged nginx image with gzip, `/health`, security headers, and runtime configuration.

## Initialize a New Monorepo

Pass `--project`, `--frontend-dir`, `--app`, and optionally `--shared-dir` and `--scope` (lowercase letters, digits, and `-` for names):

```bash
bun x @venizia/vulcan@next project init --preset ardor@next --project demo --frontend-dir apps --app admin
```

With `--scope @acme`, the package name becomes `@acme/admin` while the folder stays `apps/admin`. Omit any flag in a terminal to be prompted. Without a terminal, `vulcan project sync` writes Claude files by default.

`init` runs `git init`, `bun install`, `vulcan project sync`, `typecheck`, `lint`, `test`, `compile`, `vulcan project doctor`, and `vulcan okf check --strict`.

### What it Created

```text
demo/
  package.json  Makefile  README.md  AGENTS.md  .gitignore  .dockerignore
  .configs/vulcan.config.mts
  .agents/rules/  .agents/knowledge/{index.md,packages/admin.md}
  apps/admin/
    package.json  tsconfig.json  .env.example
    .configs/linters/{lint.toml,oxlint.config.ts}  .configs/formatters/fmt.toml
    .configs/builders/{vite.config.mts,Dockerfile,nginx.conf.template}
    .configs/builders/nginx-snippets/{security-headers.conf,api-proxy.conf}
    .configs/builders/docker-entrypoint.d/{40-runtime-config.sh,45-api-proxy.sh}
    src/index.html  src/public/config.js  src/main.tsx  src/application.ts
    src/application.test.ts  src/boot.test.ts
    src/configurations/admin.configuration.ts
    src/pages/home.tsx
    src/components/shadcn/{button,card}.tsx
    src/themes/index.css  src/themes/cn.ts
```

Key files:

- `src/configurations/admin.configuration.ts` binds `REST_DATA_PROVIDER_OPTIONS` (reading `VITE_API_URL` via `RuntimeConfig.get`, defaulting to `/api`) and `AUTH_PROVIDER_OPTIONS` as `{ use: false }` (public app).
- `.env.example` lists `PORT` (default 5173), `API_URL` (the backend the dev server proxies `/api` to) and `VITE_API_URL`. Copy it to `.env` to change them; `.env` stays out of git and out of the image.
- `src/pages/home.tsx` calls `GET /api/hello` through `dataProvider.send` (not raw `fetch`). Replace it with your own pages.
- `src/components/shadcn/*` are copied directly into the app with no `components.json`; run `bunx shadcn init` before adding more with the shadcn CLI.
- `src/themes/index.css` configures Tailwind CSS v4 with light/dark tokens and no `tailwind.config` file.
- `src/application.test.ts` checks the API URL (default and from `config.js`) and that sign-in is off; `src/boot.test.ts` verifies the app starts.

### An image of the app

Build from the monorepo root so workspace packages and `bun.lock` are in context. Commit first, because `Dockerfile` rejects `HEAD` and requires a commit SHA of at least 7 lowercase hex characters:

```bash
git add . && git commit -m "First commit"
docker build -f apps/admin/.configs/builders/Dockerfile -t admin \
  --build-arg APP_BUILD_COMMIT="$(git rev-parse HEAD)" \
  --build-arg APP_BUILD_BRANCH="$(git rev-parse --abbrev-ref HEAD)" .
docker run --rm --network host -e API_UPSTREAM=http://127.0.0.1:3000 admin
```

Open `http://localhost:8080`. On Linux, `--network host` lets the container reach a backend on port 3000. In compose or a cluster, set `API_UPSTREAM=http://api:3000`.

- nginx resolves `API_UPSTREAM` via DNS, not `/etc/hosts`, so `--add-host` has no effect (IP addresses work).
- An unresolvable host does not stop startup: the page loads, and `/api` returns 502 until DNS resolves.

What the image does:

- **Three stages:** `deps` runs `bun install --frozen-lockfile --ignore-scripts`, `builder` runs `bun run compile`, and `production` serves `dist/` from unprivileged nginx on port 8080 with SPA fallback to `index.html`.
- **`/api` proxy:** `45-api-proxy.sh` enables `/api` from `nginx-snippets/api-proxy.conf` when `API_UPSTREAM` (default `http://api:3000`) is non-empty. Set `-e API_UPSTREAM=` behind a gateway to disable it. Invalid address characters stop startup; `NGINX_LOCAL_RESOLVERS` must also be non-empty valid addresses when `API_UPSTREAM` is non-empty. Behind a proxy, browsers can forge leading `X-Forwarded-For` entries and `$scheme` is always `http`, so trust only entries added by your own proxy (or replace `X-Forwarded-For` with `$remote_addr` when exposed directly).
- **`/health`:** Returns `200 ok` from nginx alone with `Cache-Control: no-store`.
- **Compression:** Gzips text, JS, CSS, JSON, and SVG.
- **Security headers:** Every location sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, and `Content-Security-Policy-Report-Only`; `server_tokens off` hides the nginx version. Adapt `connect-src` and other directives in `nginx-snippets/security-headers.conf`, then rename to `Content-Security-Policy` to enforce.
- **No leaked env files:** The `deps` stage fails if any `.env*` file other than `.env.example` exists in the build context.
- **Build arguments:** `APP_BUILD_COMMIT` is required (sets `org.opencontainers.image.revision`). `APP_BUILD_BRANCH` and `APP_BUILD_VERSION` are optional. `BUN_CONFIG_REGISTRY` defaults to empty; pass credentials via BuildKit secret mounts, never in the URL.

To avoid re-running `bun install` on every source edit, replace the full-context copy with explicit workspace `package.json` copies.

### One image for every environment

Instead of baking URLs into `vite build`, `40-runtime-config.sh` writes `/config.js` (`window.__APP_CONFIG__`) from the container's `VITE_` variables on startup:

```bash
docker run --rm -p 8080:8080 \
  -e API_UPSTREAM=http://api:3000 \
  -e VITE_API_URL=https://api.example.com \
  admin
```

`index.html` loads `/config.js` before the app bundle. `RuntimeConfig.get` checks `window.__APP_CONFIG__`, then `buildTimeEnv` (`import.meta.env`), then `defaultValue`. Empty or whitespace-only values count as unset.

Use `RuntimeConfig.getRequired` for values the app cannot run without. Missing values throw an error carrying `normalized.code === RUNTIME_CONFIG_REQUIRED_CODE` and `extra.key` (never the value). Both methods accept `transform`; a throwing transform (or `undefined`/`null` on `getRequired`) throws `RUNTIME_CONFIG_INVALID_CODE`.

- **Only `VITE_` variables are published** (`VITE_` followed by uppercase letters, digits, and underscores). All other variables stay inside the container.
- **Published values are public.** Never put secrets in a `VITE_` variable.
- **Secret tripwire:** Any `VITE_` name containing `SECRET`, `PASSWORD`, `PASSWD`, `PASSPHRASE`, `PASSCODE`, `PRIVATE`, `CREDENTIAL`, `TOKEN`, or `PASS` as a whole word (for example `VITE_PASS` or `VITE_DB_PASS_URL`), or a URL value with `user:pass@`, stops startup and prints only the variable name (a best-effort tripwire, not a secret scanner). Names with `KEY` are allowed.
- **Escaping:** Control characters, quotes, backslashes, `<`, `>`, and `&` are escaped as JavaScript Unicode/string escapes.
- **Caching and overrides:** nginx serves `/config.js` with `Cache-Control: no-store`. A read-only file mounted over `/config.js` is kept untouched.

In dev and `vite build`, `src/public/config.js` is empty so values fall back to `.env`.

#### Require variables

To fail container startup when required environment variables are missing, set `APP_REQUIRED_ENV` in the Dockerfile (override per environment with `-e`):

```dockerfile
ENV APP_REQUIRED_ENV="VITE_API_URL,API_UPSTREAM"
```

- Entries are comma-separated; spaces and empty entries are ignored. Any valid variable name (`[A-Za-z_][A-Za-z0-9_]*`) is allowed, though non-`VITE_` names are still never published.
- A listed variable that is unset or empty stops the container (exit 1). Every missing name is listed (never values) and `config.js` is not written.
- An invalid name stops startup and reports its position.
- Unset `APP_REQUIRED_ENV` skips the check. A mounted read-only `config.js` skips all checks.

### Expected API

The generated app has no sign-in and expects `GET /api/hello` to return `{ "message": "..." }`. Add resources in `src/main.tsx`. For sign-in, see [Add sign-in](../tutorials/add-sign-in).

## Add an Admin to an Existing Monorepo

Run at the monorepo root:

```bash
bun x @venizia/vulcan@next package add --preset ardor@next --app web --frontend-dir apps --api api
```

`--api` names the backend app to proxy `/api` to; pass `--no-api` if there is none. Without either flag in a non-interactive shell, the command exits with an error. `--scope @acme` sets the package name to `@acme/web`. Dev ports start at 5173 (or the next free port), reading the proxy port from the backend's `.env.example`.

Existing catalog versions of IGNIS packages and `@venizia/dev-configs` (the preset requires `^0.5.2-1`) are kept. If a pinned IGNIS or `@venizia/dev-configs` version does not meet the preset's range, `add` stops before writing any files.

## Add a Feature Library

Create a shared package of routes, resources, and messages:

```bash
bun x @venizia/vulcan@next package add --preset ardor@next --lib merchant --dir libs --scope @acme
```

`src/feature.ts` exports `Feature.define({ name: 'merchant' })`, with a starter `src/feature.test.ts`. There is no bundler or dev server: consuming apps compile the source. `@venizia/ardor`, `react`, `react-dom`, `react-router-dom`, `reflect-metadata`, and the rest of ARDOR's React peers are peer dependencies. Mount the feature by listing it in `features()`.

## Next Steps

Run `cd <project> && make dev` (or `bun run server:dev` inside the app folder) and open `http://localhost:5173/`.

- [Setup](./setup)
- [Quickstart](./5-minute-quickstart)
- [Vite setup](./vite-setup)
