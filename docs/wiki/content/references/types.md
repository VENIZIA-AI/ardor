---
title: Types
description: Non-obvious type contracts, edge cases, and traps across ARDOR packages.
---

# Types

Your editor shows the fields of every exported ARDOR interface and const class. This page records only the contracts and traps that a type signature alone hides.

## `@venizia/ardor-kernel`

- **`IdType`** is `string | number` and intentionally excludes IGNIS's `bigint`, which `JSON.stringify` and react-admin reject.
- **`TConstValue`, `TStringConstValue`, `TNumberConstValue`** keep regular literal unions (`& {}`) from const classes.
- **`TPaths<T>` vs `TFullPaths<T>`:**
  - `TPaths` stops at arrays, `Date`, `RegExp`, `ReadonlySet`, `ReadonlyMap`, `Promise`, functions, and `any`, up to depth 10 by default.
  - `TFullPaths` descends into arrays (resetting `DeepLevel` to 10 for each array element) and has no leaf guard for `Date`, `RegExp`, `Set`, `Map`, or functions.
- **`ISendParams`** is closed, so unknown keys fail to compile. Its `method` field is typed optional, yet `dataProvider.send` throws at runtime without it.
- **`ICustomParams`** requires an index signature, so spread react-admin parameter interfaces (`{ ...params }`) when passing them.
- **`IStoredAuthUser`** has no index signature (your own matching interface fits it); every field is absent when nothing is stored.
- **`TRequestTimeoutOptions.milliseconds`** must be a positive integer; invalid values throw when the provider is built.
- **`IStorageCodec<TValue>.decode`** may throw; `BrowserStorage.get` catches it and returns the fallback.
- **`IApplicationInfo`** extends IGNIS's `IApplicationInfo`, so extra custom keys read as `unknown`. Setting `id` scopes browser storage keys across apps on one origin.
- **`TAuthProviderOptions`:** leaving `CoreBindings.AUTH_PROVIDER_OPTIONS` unbound means `{ use: false }`, so every page is public.
- **`IFeatureBase.permissions`** is descriptive metadata only and enforces nothing; `access` on a route or menu entry triggers `canAccess`.
- **`IPermissionProvider`** only controls what the UI shows; the backend must enforce every permission on every request.
- **`IRolePermissionProviderOptions.grants`** patterns allow only one dot (`'<resource>.<action>'`, `'<resource>.*'`, `'*.<action>'`, `'*'`), and invalid patterns throw on build. A resource name containing `.` cannot be named exactly; use `'*.<action>'` or `'*'`, or avoid dots in the resource name.
- **`ICoreBindingTypes` / `TCoreBindingType<TName>`:** empty in kernel. `@venizia/ardor-admin` augments `restDataProvider`, `authProvider`, `i18nProvider`, and `i18nProviderOptions`; any unmerged key resolves to `unknown`.

## `@venizia/ardor-admin`

- **`IDataProvider.send`** returns `unknown` data without a `schema`. With a `schema`, responses rejected by the schema throw `FetchSchemaError` (502).
- **`TReactAdminAuthProvider`** makes `getPermissions` required (it is optional in `ra-core`).
- **`IAuthProvider.getRoles`** returns browser-held role names for UI display only; never treat them as authorization.

## Related

- [Binding keys](binding-keys)
- [Data provider](data-provider)
- [Hooks](hooks)
