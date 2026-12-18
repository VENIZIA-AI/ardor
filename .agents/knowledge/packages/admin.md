---
type: Package
title: admin
description: The react-admin adapter package that confines the framework's ra-core usage behind ARDOR's providers and hooks.
resource: packages/admin/src/index.ts
tags: [package, admin, react-admin, ra-core, i18n, data-provider]
---

`@venizia/ardor-admin` is the react-admin adapter of ARDOR. It is the single place in the framework that touches `ra-core` - every hook, provider and component that wraps react-admin lives here, and no other framework package (kernel, react, ardor) imports `ra-core`. Applications still import it directly for their own pages - the 5-mins-qs example does. This confinement matters: if react-admin's API shifts, or a team ever wants to swap the admin layer, the blast radius is this one package. Consumers normally never install it directly - they pull in [`@venizia/ardor`](/packages/ardor.md), which re-exports it alongside [kernel](/packages/kernel.md) and [react](/packages/react.md). An application that adds translation keys augments `@venizia/ardor` (`declare module '@venizia/ardor'`), so it needs no dependency on this package, as the 5-mins-qs and vert-admin examples show.

## What it exports

The package barrel (`src/index.ts`) re-exports one barrel per domain: `application`, `auth`, `common`, `data`, `error`, `feature` and `i18n` (see [Package layout](/conventions/package-layout.md)).

Application (`src/application/index.ts`):
- `BaseArdorApplication` - the class an app extends. It extends the kernel's `AbstractArdorApplication` and overrides `bindDefaults()` to bind `DefaultAuthService`, `DefaultRestDataProvider`, `DefaultI18nProvider` and `DefaultAuthProvider` as SINGLETON defaults, so an app binds only their options. It lives here, not in the kernel, because the kernel cannot import the providers. `@venizia/ardor` re-exports it.
- `useDocumentTitle` - sets the tab title to the screen title plus `appTitle` and restores the title it replaced on change or unmount, unless a newer title was written since; `fallback: true` makes a layout's call a base title that screens override.

Data (`src/data/index.ts`):
- `DefaultRestDataProvider` (the default: list totals from `Content-Range`) and `CountRestDataProvider` (only for a backend that sends none) - implementations of react-admin's data provider contract, translated into ARDOR's REST/filter vocabulary. React-admin's pagination, sort and filter parameters are mapped onto the `{ where, order, limit, skip, fields, include }` shape used by `@venizia/ignis-filter`. This is the concrete edge of the [data provider pipeline](/architecture/data-provider-pipeline.md). The mapping itself is `ListFilterBuilder` (`packages/admin/src/data/list-filter.builder.ts`), which `buildListFilter` delegates to. Its protected hooks: `createNetworkService()` (the one place the `DefaultNetworkRequestService` is built, once, on first use - return a subclass that overrides `refreshToken`, `onAuthFailure`, `resolveAuthToken`, `isNoAuthPath` or `buildRequestTracingId`), `buildListFilter({ params })` (shared by `getList` and `getManyReference`) and `toAffectedIds({ rows })`; `value()` keeps react-admin's positional signatures.

Auth (`src/auth/index.ts`):
- `DefaultAuthProvider` - the react-admin auth provider, feeding into [auth recovery](/architecture/auth-recovery.md) and respecting [no-auth paths](/architecture/no-auth-paths.md). The options are data (`paths.signIn`, `paths.checkAuth`, `paths.afterLogin`); the page paths are protected getters (`signInPath`, `afterLoginPath`, `loginPagePath`, `unauthorizedPagePath`), `login` keeps the 0.1.3 type `(params) => Promise<unknown>`, `value(container)` reads the optional `CoreBindings.DEFAULT_AUTH_SERVICE` for the network service, which the default `refreshToken` saves through when `authRecovery.refreshTokenPath` is set, and `refreshToken()` calls the network service's `refresh()`; the protected `onSessionStarted` and `onSessionCleared` hooks fire once per change of the session the provider sees (see [auth recovery](/architecture/auth-recovery.md)). `login` posts to `paths.signIn` (default `/auth/sign-in`) and is a sequence of four protected hooks, each taking one `opts` object (IGNIS style; the options are `TAuthProviderOptions`, `{ use: false }` or `{ use: true }` with the data-only `IAuthProviderOptions` `paths`, read through the protected `paths` getter, empty when `use` is false): `buildSignInBody({ params })` (the IGNIS body `{ identifier: { scheme: 'username', value }, credential: { scheme: 'basic', value } }` from `params.username` and `params.password`; return `params` to post the form), the response read by `readSignInSession`, `beforeSaveSession({ session, params })` (awaited, a no-op by default; a throw or rejection rejects `login` and saves nothing), `saveSession({ session, username })` (default `authService.saveAuth`; a no-op override keeps the session elsewhere and `login` still resolves) with `resolveUsername({ params })` (default `params.username`). The response is `{ userId, token: { value, type } }` or the IGNIS auth component's `{ token: '<jwt>' }` (a Bearer token; the user id from the JWT's `userId`, else `sub` claim; no token or no user id rejects with `[login]`), with `roles` from the response, else the token's `roles` claim (strings, or objects named by `identifier`, else `name`) saved where `getRoles` reads them, replacing the last user's. `DefaultAuthService.saveAuth` takes `roles`, and leaves the stored roles alone when it gets none. `checkAuth` and `checkError` redirect to `/login`, absolute: a relative `login` looped on a nested route. A 403 redirects to `unauthorizedPagePath`, `/access-denied` since 0.4.8 (was `/unauthorized`, which nothing mounted): react-admin's own route, where `ArdorApplication` passes `AccessDeniedPage` (`auth/access-denied.tsx`, keys `ardor.access_denied.*`) as `accessDenied` unless the app passes its own.
- `useRefreshToken` - drives token refresh as part of [auth recovery](/architecture/auth-recovery.md).
- `useRoles` - the signed-in user's roles as a `ReadonlySet<string>`, from the `DefaultAuthService` bound under `DEFAULT_AUTH_SERVICE` (optional; empty when none is bound). It follows `subscribe`, so it re-renders on a session change in this tab or another, and keeps one set while the roles are equal.
- `AccessDeniedPage` - the default `accessDenied` page of `ArdorApplication`, at `/access-denied`.

i18n (`src/i18n/index.ts`):
- `DefaultI18nProvider`, plus bundled `englishMessages` and `vietnameseMessages` - the concrete i18n provider for react-admin, part of the framework's [i18n](/architecture/i18n.md) story. The messages (the features', the application's source and English) are merged by a small internal `mergeMessages` (`src/i18n/merge-messages.ts`, not exported by the package: a later source wins, groups merge, a value that does not fit the shape already there - an array, a number, `null`, a text over a group, a group over a text - is left out and logged, an `undefined` never overwrites, `__proto__` is dropped); neither `ardor-admin` nor `ardor-react` depends on `lodash`. Its hooks are `resolveInitialLocale({ locales })` (the stored locale, else the first of `navigator.languages` that the app offers, each tried as the full tag and then as its primary subtag, read when the provider is built, never at import) and `composeMessages({ locale, messages, fallback })` (English, the fallback locale's messages, then the locale's, later over earlier).
- `useTranslate` - a typed wrapper over react-admin's translate hook.
- `useUntypedTranslate` - ra-core's `useTranslate` with a `string` key, for keys that exist only at run time; `useTranslate` is that function with the narrower key type (`TUseTranslateFn`).
- `useRequestHeaderLocale` - reads locale for outgoing request headers, connecting to the [header protocol](/architecture/header-protocol.md).
- `useHtmlLang` - keeps `document.documentElement.lang` on the ra-core locale, for screen readers.

Features (`src/feature/index.ts`):
- `Features` (static `define`, `read`, `mount`, `hasPendingMessages`, `loadMessages`, `verifyMessages`), `TFeature` (`IFeatureBase` plus `resources`, `routes` and `messages`), `TArdorRoute` (`RouteProps` plus an optional `access`, which `ArdorApplication` renders inside `Authenticated` and `CanAccess`), `IRouteAccess` and `TFeatureMessages` (per locale, the messages or a loader for them). `FeatureMessagesHelper` stays internal. See [feature modules](/architecture/feature-modules.md).
- `useMenuEntries` - the `menu` entries of the mounted features that `canAccess` allows (all without a `canAccess`; none with `access` while a check is pending), as `TFeatureMenuEntry`. In `Ardor`. See [feature modules](/architecture/feature-modules.md).
- `useFeatures` - the features `ArdorApplication` mounts (its `features` prop, else every bound one), through an internal context holding a container that binds only `CoreBindings.FEATURES`; outside the shell, the features bound in the container, `[]` when none is bound. See [feature modules](/architecture/feature-modules.md).

Errors (`src/error/index.ts`):
- `ErrorText` - a static `resolve` helper that picks the error text for an `ApplicationError` (`'text'`, `'generic'` or `'none'`) by the same rule `useNotifyError` follows.
- `TErrorText`, `TErrorTextTranslate` - the result type of `ErrorText.resolve` and the type of the `translate` argument, exported from `@venizia/ardor-admin` and `@venizia/ardor` beside `ErrorText`.
- `useNotifyError` - surfaces failures through react-admin's notification system, tying into [error flow](/architecture/error-flow.md).

Common (`src/common/index.ts`): the shared types (`types.ts`), listed under "Types worth knowing" below. `wire-methods.ts` (`WireMethods`, shared by auth and data) is internal.

There is no CRUD service: a class that calls one REST resource is an `HttpRepository` from the kernel's `./repository` sub-path (see [kernel](/packages/kernel.md)). `BaseCrudService` and `ICrudService` were removed on 2026-10-02.

The package also exports `ArdorApplication` - the `CoreAdmin` root component that react-admin apps mount, wired from the [DI container](/architecture/di-in-the-browser.md) as part of the [application lifecycle](/architecture/application-lifecycle.md).

It mounts every feature the application bound under `CoreBindings.FEATURES`, unless its optional `features` prop gives a list: a shell filters `Features.read({ container })` with its own rule and passes the result. ARDOR reads no context, never re-reads the list for a new workspace (the app remounts with a `key`), and a feature left out is not unbound - its configurations stay bound and its messages stay in the i18n provider.

Types worth knowing: `IDataProvider`, `IAuthProvider`, `II18nProviderOptions`, `IArdorApplicationProps`, `TUseTranslateKeys`.

## The augmentation it owns

`IUseTranslateKeysOverrides` is declared in this package specifically so that applications can extend the set of translation keys `useTranslate` knows about, following the framework's general [module augmentation](/architecture/module-augmentation.md) pattern used across [hooks and context](/architecture/hooks-and-context.md). An application augments it like this:

```typescript
declare module '@venizia/ardor' {
  interface IUseTranslateKeysOverrides extends Record<TFullPaths<typeof messages>, unknown> {}
}
```

This gives `useTranslate` compile-time awareness of an application's own message catalogue, without the admin package needing to know about application-specific keys up front.

## Why ra-core is confined here

ARDOR's [design decisions](/overview/design-decisions.md) treat react-admin as an implementation detail of the admin layer, not a framework-wide dependency. [`@venizia/ardor-kernel`](/packages/kernel.md) and [`@venizia/ardor-react`](/packages/react.md) know nothing about `ra-core` - they define the DI container, application lifecycle and generic React bindings. Only this package speaks react-admin's provider interfaces and hook shapes. That separation keeps the kernel and react layers reusable even if the admin UI technology changes, and it means anyone debugging a react-admin-specific quirk knows exactly which package to look in.
