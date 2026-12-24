---
title: Quickstart
description: Build a small ARDOR admin by hand in a Vite project, with a datasource, repository, configuration class, resource page, and login page.
---

# Quickstart

Build a small ARDOR admin by hand against a stub API. To generate a ready-made project instead, see [Create a project](create-a-project).

> [!NOTE]
> Start from the Vite `react-ts` project in [Setup](setup). Do step 7 first if you want files to compile as you add them. You can delete the template's `src/App.tsx`, `src/App.css`, `src/index.css`, and `src/assets`.

## 1. The datasource

Create `src/datasources/api.datasource.ts`:

<<< @/../../../examples/5-mins-qs/src/datasources/api.datasource.ts{ts}

`@datasource()` marks the class for `artifacts()` ([Auto boot](../core-concepts/auto-boot)). `baseURL: '/api'` is proxied by Vite, and `DefaultNetworkRequestService.readAuthTokenFromStorage` attaches the stored token. To share the data provider's headers and 401 refresh, spread `getDataSourceAuth()` instead ([Resources and pages](../core-concepts/resources-and-pages)).

## 2. The repository

Create `src/repositories/product.repository.ts`:

<<< @/../../../examples/5-mins-qs/src/repositories/product.repository.ts{ts}

`@repository({ type: RepositoryTypes.REMOTE, dataSource: APIDataSource })` injects `APIDataSource`. `RepositoryTypes.REMOTE` marks an `HTTPRepository` (server-owned data). `countExpensive` sends a filter and reads the total from `Content-Range`.

## 3. The configuration

Create `src/configurations/admin.configuration.ts`:

<<< @/../../../examples/5-mins-qs/src/configurations/admin.configuration.ts{ts}

`BaseArdorApplication` binds the singleton providers; this class binds only their options through `@provide({ key })`. Auth uses `{ use: true }` because this app signs in. See [Configuration](../core-concepts/configuration).

## 4. The application

Create `src/application.ts`:

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

`artifacts()` returns `[AutoArtifacts]`. An application registers only what `artifacts()` and `features()` list.

> [!WARNING]
> Keep each decorated class in its own file, and do not define decorated classes in the module that imports AutoArtifacts. Otherwise a circular import leaves an entry undefined when startup registers it.

## 5. Pages

Create `src/pages/product-list.tsx`:

<<< @/../../../examples/5-mins-qs/src/pages/product-list.tsx{tsx}

- `useListContext` holds `data`, `total`, and `isPending`; `useLogout` signs out.
- `Ardor.useRepository({ target: ProductRepository })` resolves the repository by class.
- `Ardor.useTranslate()` checks keys from the configuration; errors go to `Ardor.useApplicationLogger()`.

Create `src/pages/login.tsx`:

<<< @/../../../examples/5-mins-qs/src/pages/login.tsx{tsx}

The login form calls `useLogin()` from `ra-core`; `DefaultAuthProvider` sends the request.

## 6. Mount the application

Create `src/main.tsx`:

<<< @/../../../examples/5-mins-qs/src/main.tsx{tsx}

Await `application.start()` before rendering `ArdorApplication` ([Application](../core-concepts/application)). `reduxStore` is optional and omitted here.

## 7. Configure Vite

Replace `vite.config.ts` at the project root:

<<< @/../../../examples/5-mins-qs/.configs/builders/vite.config.ts{ts}

`IgnisArtifactsVitePlugin` builds `AutoArtifacts` from `src/`, the proxy forwards `/api` to port 3100, and `strictExecutionOrder: true` prevents `Reflect.getMetadata is not a function` in production builds ([Vite setup](./vite-setup)).

## 8. Run it

Start the stub API in one terminal:

```bash
mkdir api
curl -fsSL https://raw.githubusercontent.com/VENIZIA-AI/ardor/main/examples/5-mins-qs/api/server.ts -o api/server.ts
bun run api/server.ts
```

Start Vite in another terminal:

```bash
bun run dev
```

Open `http://localhost:5173` and sign in with `admin` / `admin`. With your own IGNIS API, skip the stub and update the proxy target in `vite.config.ts`.

## Your API is not this one

- **No sign-in.** Bind `{ use: false }` (or omit `AUTH_PROVIDER_OPTIONS`), omit `loginPage`, and set `noAuth: { regex: /./ }` on `REST_DATA_PROVIDER_OPTIONS`. Every page is then public.
- **Different sign-in path or body.** Set `paths.signIn` in auth options and add that path to `noAuth.paths`. To change the request body, override `buildSignInBody` on a `DefaultAuthProvider` subclass ([Add sign-in](../tutorials/add-sign-in#another-sign-in-body)).

## Next steps

- [Application](../core-concepts/application)
- [Build an Admin](../tutorials/build-an-admin)
- [Auth provider](../../references/auth-provider)
