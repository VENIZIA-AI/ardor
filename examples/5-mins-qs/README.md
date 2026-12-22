<h1 align="center">
  <a href="https://ardor.venizia.ai/guides/get-started/5-minute-quickstart">
    <img src="../../docs/wiki/content/public/readme/example-5-mins-qs.webp" alt="5-minute quickstart - Sign-in, a product list and a repository, against a stub API." width="100%">
  </a>
</h1>

The smallest ARDOR application that does something real: one application class, one repository
declared with `@repository`, one resource page, sign-in through the auth provider, and a stub API to run it
against.

## Run it

```bash
bun install && make build  # once, from the repository root
cd examples/5-mins-qs
bun run server:dev          # the stub API on :3100 (sign in with admin / admin) and Vite on :5173
```

Open <http://localhost:5173>, sign in, and the product list loads through `DefaultRestDataProvider`
with the total read from `content-range`; the "expensive products" count comes from `ProductRepository`,
resolved with `useRepository`.

## What it shows

| File | What it shows |
| --- | --- |
| `src/application.ts` | The application alone: `artifacts()` returns `AutoArtifacts`, the list of decorated classes the build made |
| `src/datasources/api.datasource.ts`, `src/repositories/product.repository.ts` | An `HTTPDataSource` and an `HTTPRepository`, one decorated class per file, found by the build and bound at start |
| `src/configurations/admin.configuration.ts` | The options of the REST data, auth and i18n providers, as `@provide` methods: `BaseArdorApplication` binds the providers |
| `src/pages/product-list.tsx` | `useListContext` + `Ardor.useRepository` + `Ardor.useTranslate` in one component |
| `src/main.tsx` | `ArdorApplication` receiving the container |
| `.configs/builders/vite.config.ts` | `IgnisArtifactsVitePlugin`, the `/api` proxy and `strictExecutionOrder`, and a chunk of its own for React, as the preset has |
| `api/server.ts` | The list contract the data provider expects |

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>ARDOR is built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
