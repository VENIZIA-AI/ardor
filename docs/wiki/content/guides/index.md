---
title: ARDOR Guides
description: Getting started tutorials, core concepts, and upgrade guides for ARDOR applications.
---

# ARDOR Guides

ARDOR structures `ra-core` applications inside an IGNIS inversion-of-control container. It ships:

- **Container and React hooks** (`@venizia/ardor-kernel`, `@venizia/ardor-react`). `@venizia/ardor` re-exports these and `@venizia/ardor-admin`.
- **Admin providers** (`@venizia/ardor-admin`): REST data provider, 401 token refresh, and i18n for `ra-core`.
- **HTTP repository** on `@venizia/ardor/repository`, sharing the data provider's token and 401 refresh via `getDataSourceAuth()`.
- **Runtime configuration** via `RuntimeConfig.get` and `RuntimeConfig.getRequired` reading `window.__APP_CONFIG__`. See [One image for every environment](./get-started/create-a-project#one-image-for-every-environment).
- **A VULCAN preset** that scaffolds an admin with Tailwind CSS, nginx (`/health`, gzip, security headers), and runtime configuration.

ARDOR is pre-1.0, and any release (patches included) can break. See [where ARDOR is today](./get-started/philosophy#where-ardor-is-today).

<div class="guide-cards">
<a href="./get-started/create-a-project" class="guide-card">
  <h3>Create a Project</h3>
  <p>Scaffold a monorepo with an admin, or add one to an existing monorepo</p>
</a>
<a href="./get-started/setup" class="guide-card">
  <h3>Setup</h3>
  <p>Install Bun, peers, and TypeScript decorator settings by hand</p>
</a>
<a href="./get-started/5-minute-quickstart" class="guide-card highlight">
  <h3>Quickstart</h3>
  <p>Build a small admin by hand against a stub API</p>
</a>
<a href="./get-started/vite-setup" class="guide-card">
  <h3>Vite setup</h3>
  <p>Module order flag, chunk splitting, and buildInfoFile</p>
</a>
<a href="./tutorials/build-an-admin" class="guide-card">
  <h3>Build an Admin</h3>
  <p>List, create, edit, and delete pages for one resource</p>
</a>
<a href="./tutorials/add-sign-in" class="guide-card">
  <h3>Add Sign-In</h3>
  <p>Sign-in, roles, token refresh, and sign-out</p>
</a>
<a href="./tutorials/add-a-language" class="guide-card">
  <h3>Add a Language</h3>
  <p>Message bundles, typed keys, and locale switching</p>
</a>
<a href="./core-concepts/application" class="guide-card">
  <h3>Application</h3>
  <p>BaseArdorApplication lifecycle and root component</p>
</a>
<a href="./core-concepts/configuration" class="guide-card">
  <h3>Configuration</h3>
  <p>Provider options and singletons with @configuration()</p>
</a>
<a href="./core-concepts/providers" class="guide-card">
  <h3>Providers</h3>
  <p>Data, auth, i18n, network, permission, and features</p>
</a>
<a href="./core-concepts/resources-and-pages" class="guide-card">
  <h3>Resources and Pages</h3>
  <p>CRUD pages, custom routes, and CoreAdmin props</p>
</a>
<a href="./core-concepts/dependency-injection" class="guide-card">
  <h3>Dependency Injection</h3>
  <p>Resolve services and repositories across components and scopes</p>
</a>
<a href="./core-concepts/auto-boot" class="guide-card">
  <h3>Auto Boot</h3>
  <p>How the build discovers and binds decorated classes</p>
</a>
<a href="./get-started/philosophy" class="guide-card">
  <h3>Philosophy</h3>
  <p>Five design decisions behind ARDOR</p>
</a>
<a href="./migrations/upgrading-ardor" class="guide-card">
  <h3>Upgrading ARDOR</h3>
  <p>Which changelog entry and upgrade steps apply to your version</p>
</a>
</div>
