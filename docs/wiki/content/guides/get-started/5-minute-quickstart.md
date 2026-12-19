---
title: Quickstart
description: Build a small ARDOR admin by hand in a Vite project, with a datasource, repository, configuration class, resource page, and login page.
---

# Quickstart

Build a small ARDOR admin by hand: a datasource, a repository, a configuration class, a resource page and a login page. You write the files below and run them against a stub API.

> [!TIP]
> Want a running admin without writing these files? [Create a project](create-a-project) generates one with a single command. This page is the manual route, to show what each piece does.

> [!NOTE]
> Start from the Vite `react-ts` project of [Setup](setup): ARDOR installed, TypeScript set up for decorators, and the `#src` imports declared. Step 7 changes how the project builds, so do it first if you want the files to compile as you add them.
>
> The template's own `src/App.tsx`, `src/App.css`, `src/index.css` and `src/assets` stay unused. You can delete them.
>
> You also need a REST API for the data provider. Step 8 downloads a stub API to run against.

## 1. The datasource

Create `src/datasources/api.datasource.ts`:

<<< @/../../../examples/5-mins-qs/src/datasources/api.datasource.ts{ts}

The datasource is the transport for API requests.

- `@datasource()` marks the class. `artifacts()` registers it with the container (see [Auto boot](../core-concepts/auto-boot)).
- `baseURL: '/api'` is a relative path that Vite proxies to the backend.
- `DefaultNetworkRequestService.readAuthTokenFromStorage` attaches the stored token to each request.

To send the same headers as the data provider and share its 401 refresh, spread `getDataSourceAuth()` instead: see [Resources and pages](../core-concepts/resources-and-pages).

## 2. The repository

Create `src/repositories/product.repository.ts`:

<<< @/../../../examples/5-mins-qs/src/repositories/product.repository.ts{ts}

The repository gives typed access to the `products` resource.

- `@repository({ type: RepositoryTypes.REMOTE, dataSource: APIDataSource })` injects `APIDataSource` into the constructor.
- `RepositoryTypes.REMOTE` marks an `HTTPRepository`, which has no model of its own: the server owns the data.
- `countExpensive` queries the API with a filter and reads the total from the `Content-Range` response header.

## 3. The configuration

Create `src/configurations/admin.configuration.ts`:

<<< @/../../../examples/5-mins-qs/src/configurations/admin.configuration.ts{ts}

The configuration binds the options of the framework providers. `BaseArdorApplication` binds the providers themselves, each a singleton built on first use, so react-admin, the auth provider and the hooks share one data provider.

Each `@provide({ key })` method returns the options type of its key. The auth options carry `use: true` because this app signs in. See [Configuration](../core-concepts/configuration).

## 4. The application

Create `src/application.ts`:

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

The application extends `BaseArdorApplication`. Its `artifacts()` method returns `AutoArtifacts`, the list of decorated classes the build found. The application registers exactly that list: an application that lists nothing registers nothing.

> [!WARNING]
> The module that imports `AutoArtifacts` must not define decorated classes, and no decorated class may import it. Otherwise the import forms a cycle, and the list holds an entry that is not a class when startup registers it. Keep each decorated class in its own file.

## 5. Pages

Create `src/pages/product-list.tsx`:

<<< @/../../../examples/5-mins-qs/src/pages/product-list.tsx{tsx}

The list page shows the page of products that `useListContext` holds (`data`, `total`, `isPending`), and signs out with `useLogout`.

- `Ardor.useRepository({ target: ProductRepository })` resolves the repository by class, to fetch the count of expensive products on its own.
- `Ardor.useTranslate()` localizes the labels with the keys registered in the configuration.
- A failed count goes to the application logger (`Ardor.useApplicationLogger()`), never to `console`.

The `Ardor` namespace gathers every hook under one name, so a page imports one thing: see [Hooks](../../references/hooks#one-name-for-every-hook-ardor).

Create `src/pages/login.tsx`:

<<< @/../../../examples/5-mins-qs/src/pages/login.tsx{tsx}

The login page is the sign-in form that unauthenticated users see on a protected route. It calls `useLogin()` from `ra-core`, and `DefaultAuthProvider` turns the credentials into the request to the backend.

## 6. Mount the application

Create `src/main.tsx`:

<<< @/../../../examples/5-mins-qs/src/main.tsx{tsx}

`main.tsx` starts the container and mounts the React root.

- `await application.start()` binds the application, the default providers and the classes that `artifacts()` lists, then calls your `bindContext()`. The full order is in [Application](../core-concepts/application).
- `ArdorApplication` receives the started container, wraps the tree in providers and renders the `products` resource.
- The example passes no store. `reduxStore` is optional: pass one only when the app has Redux state.

## 7. Configure Vite

Replace the template's `vite.config.ts` at the project root with this one. The template's `bun run dev` and `bun run build` read only that file. A config kept anywhere else never runs, and Vite cannot resolve the decorated classes.

<<< @/../../../examples/5-mins-qs/.configs/builders/vite.config.ts{ts}

The config does three things:

- `IgnisArtifactsVitePlugin` lists the decorated classes under `src/` at build time. See [Auto boot](../core-concepts/auto-boot).
- It forwards `/api` to the stub API on port 3100. Point the proxy at your own backend when you have one.
- It sets what the preset sets for the build. `strictExecutionOrder: true` keeps a production build from failing with `Reflect.getMetadata is not a function`, and React gets a chunk of its own. See [Vite setup](./vite-setup).

## 8. Run it

The stub API lives in the ARDOR repository. Download it into your project and start it in one terminal. It listens on port 3100:

```bash
mkdir api
curl -fsSL https://raw.githubusercontent.com/VENIZIA-AI/ardor/main/examples/5-mins-qs/api/server.ts -o api/server.ts
bun run api/server.ts
```

Start the Vite development server in another terminal:

```bash
bun run dev
```

Open `http://localhost:5173` and sign in as `admin` with the password `admin`. The product list shows its total and the count of expensive products.

With your own IGNIS API, skip the stub and point the proxy in `vite.config.ts` at it.

## Your API is not this one

- **No sign-in.** Bind `{ use: false }` for `AUTH_PROVIDER_OPTIONS` (or bind nothing: unbound means the same), omit `loginPage` on `ArdorApplication`, and set `noAuth: { regex: /./ }` on `REST_DATA_PROVIDER_OPTIONS`. Every page is then public.
- **A different sign-in path.** Set `paths.signIn` in the auth options (`{ use: true, paths: { signIn } }`) and add the route to `noAuth.paths` in `REST_DATA_PROVIDER_OPTIONS`. For a different request body, subclass `DefaultAuthProvider` and override `buildSignInBody`: see [Add sign-in](../tutorials/add-sign-in#another-sign-in-body).

For complete authentication options and contracts, see [Auth provider](../../references/auth-provider).

## What you built

An admin with a datasource, a repository, a configuration class for the data, auth and i18n providers, and a localized resource page. The application registered its classes through `AutoArtifacts`, and `ArdorApplication` mounted the UI with dependency injection intact.

The project that [Create a project](create-a-project) generates is built the same way, plus Tailwind, an nginx image and runtime configuration.

## Next steps

- Learn the container lifecycle and application options: [Application](../core-concepts/application)
- Understand providers and configuration classes: [Configuration](../core-concepts/configuration)
- Build a full admin with create and edit forms: [Build an Admin](../tutorials/build-an-admin)
