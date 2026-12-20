---
title: Auto boot errors
description: Every message of the auto boot scan, start registration, mount checks, and hooks, with its cause and fix.
---

# Auto boot errors

Look up a message of [Auto boot](./auto-boot) here. `<...>` stands for a runtime value. Each entry shows the full message so you can search for the words you see.

## Build

### A class carries two stereotypes

Build error: `[ArtifactScanner] <file> | class <Class> carries <n> stereotypes (<types>) - one class is one artifact`

- **Cause:** A class has two stereotypes. **Fix:** Keep one; split the class if it serves two roles.

### A class is skipped: abstract

Build warning: `Skipped <Class> in <file> | abstract`

- **Cause:** Abstract classes are skipped. **Fix:** Make it concrete, or leave it abstract intentionally.

### A class is skipped: not a named export

Build warning: `Skipped <Class> in <file> | not a named export`

- **Cause:** Class is a default export or not exported. **Fix:** Export it by name: `export class <Class> {}`.

### A class is skipped: its decorator cannot be read

Build warning:
- `Skipped <Class> in <file> | its decorator comes from an ArtifactTypes.define the scanner cannot read: <reason>`
- `Skipped <Class> in <file> | @injectable type is not a literal or ArtifactTypes.<NAME>`

- **Cause:** Unreadable `ArtifactTypes.define` (for example in a built package) or non-literal `@injectable` type. **Fix:** Define the type in scanned source with a literal `type`, or register in `bindContext()`.

### A class is not exported under its own name

Build error: `[MISSING_EXPORT] "<Class>" is not exported by "<file>"`

- **Cause:** File exports the class under an alias (`export { Clock as Alias }`). **Fix:** Export it under its own name.

### The scan root has no src folder

Build error: `[IgnisArtifactsPlugin] <dir> has no src directory (<path>) | Auto artifacts scan the src beside the package.json of the entry module; pass IgnisArtifactsPlugin.create({ root }), or use ArtifactGroup.application() in the application's own source`

- **Cause:** Missing `src` beside `package.json`, or `root` points to a nonexistent folder. **Fix:** Pass `IgnisArtifactsVitePlugin.create({ root: 'src' })`.

### An ArtifactGroup call cannot be rewritten

Build error: `[IgnisArtifactsPlugin] An ArtifactGroup call at <file>:<line> cannot be rewritten | <reason> - write ArtifactGroup.define({ folder: '<name>' }) or ArtifactGroup.application() with the class imported under its own name`

- **Cause:** Aliased `ArtifactGroup` import, non-object argument, or non-literal `folder`. **Fix:** Rewrite the call as instructed by the message.

### A folder of ArtifactGroup holds no class (build)

Build error: `[IgnisArtifactsPlugin] ArtifactGroup '<folder>' resolved to no class | <file> - check the folder name and that its classes carry a stereotype decorator`

- **Cause:** No decorated class exists under that folder (`<folder>` is `<application>` for `ArtifactGroup.application()`). **Fix:** Fix the folder name or add stereotypes.

## Start

Manual methods (`service()`, `repository()`, `dataSource()`, `component()`) throw the same errors as `artifacts()`.

### The application did not register decorated classes

Start warning (if nothing was registered) or debug line (otherwise): `[artifacts] <Application> did not register <n> decorated class(es): <names> | List them in artifacts() (AutoArtifacts lists the classes of this package's src) or register them by hand; a class of another application on the same page is listed too`

- **Cause:** Decorated classes were never listed (or belong to another app on the same page). **Fix:** Return `AutoArtifacts` from `artifacts()` with `IgnisArtifactsVitePlugin.create()` in `vite.config.ts`, or register in `bindContext()`.

### An ArtifactGroup holds no class (start)

Start error: `[ArtifactGroup] '<folder>' resolved to no class | Defined in <module> - check the folder name and that its classes carry a stereotype decorator`

- **Cause:** The Vite plugin did not transform the file defining the group (`<folder>` is `<application>` for `ArtifactGroup.application()`). **Fix:** Enable `IgnisArtifactsVitePlugin.create()` in `vite.config.ts` and define the group in a built file.

### Code read a category of a group

Start error: `[@venizia/ignis-boot/auto] The application artifacts are resolved when artifacts are registered | A function that walks configs.artifacts must pass a group through untouched (check `isArtifactGroup`) instead of reading its categories`

- **Cause:** Code read a category (such as `.services`) off a group (`[ArtifactGroup]` prefix for `ArtifactGroup.define`). **Fix:** Do not read categories off `artifacts()`; the app resolves groups at start.

### Two classes derive one key

Start error: `[registerArtifacts] Two classes derive the binding key '<key>' from their class name, and the second would silently replace the first | A minified build renames classes - pin 'binding: { namespace, key }' or build with names kept (keepNames). A module evaluated twice by hot reload does the same - set 'bootChecks.allowDerivedKeyCollision' in that development setup`

- **Cause:** Duplicate class name (two files, minifier rename, or HMR double evaluation). **Fix:** Rename one, pin `binding: { namespace, key }`, enable `keepNames`, or set `bootChecks.allowDerivedKeyCollision` in dev HMR.

### Two classes pin one key

Start error: `[<caller>] '<B>' and '<A>' both end on '<key>', and at least one of them pins it | Two different classes must not share a pinned binding key; a subclass may pin its parent's key to override it`

- **Cause:** Two unrelated classes collide on a pinned key. **Fix:** Use distinct keys, filter one with `when`, extend the parent class, or override in `bindContext()`.

### A when function threw

Start error: `[ArtifactIndexHelper] the `when` of <Class> threw | <reason>`

- **Cause:** A `when` function threw (conditional entries read `a conditional index entry`). **Fix:** Return a boolean (or promise of one); return `false` instead of throwing.

### A key is held with allowOverride false (registration)

Start error: `[registerArtifacts] '<key>' is held by <Class> with allowOverride false, and <Other> would replace it | Give one of them another key, or bind the intended one in bindContext()`

- **Cause:** Another class (even a subclass) tried to replace a locked key. **Fix:** Use another key or override in `bindContext()` (re-registering the same class passes).

### A key is held with allowOverride false (bindingList)

Start error: `[bindingList] '<key>' is held by <Class> with allowOverride false, and bindingList() would replace it with <Other> | Bind it in bindContext() to override on purpose, or drop allowOverride: false`

- **Cause:** `bindingList()` targeted a locked key. **Fix:** Override in `bindContext()` or remove `allowOverride: false`.

### The application was started twice

Start error: `[start] <Name> was already started | A start that failed leaves the application half bound too: create a new instance to start again`

- **Cause:** `start()` called twice on one instance (including after a failed first call). **Fix:** Create a new instance.

### A configuration waits for one that is not registered

Start error: `[sortConfigurationsTopologically][<Class>] Declared 'after' dependency '<Name>' is not registered as a configuration`

- **Cause:** An `after` entry is not a registered configuration (missing, filtered by `when`, or not a `@configuration()`). **Fix:** Register it or remove it from `after`.

### Configurations wait for each other

Start error: `[sortConfigurationsTopologically] Dependency cycle detected in configurations: <A>, <B>`

- **Cause:** Circular `after` dependencies. **Fix:** Remove one `after` entry to break the cycle.

### A registration by hand found the key taken

Start error: `[<caller>] Binding key already registered: '<key>' | 'allowOverride: false' was set and this key collides with an existing binding | Use a distinct 'opts.binding' key, or drop 'allowOverride: false' if overriding is intentional`

- **Cause:** Manual registration with `allowOverride: false` (or `bootChecks.binding.allowOverride: false`) hit an existing binding (re-registering the same class passes). **Fix:** Pick a distinct `binding` key or drop `allowOverride: false`.

### The application info is wrong

Start errors (only `APPLICATION_INSTANCE` is bound when these throw):
- `[appInfo] getAppInfo() must return an object | Return { name, version, description }`
- `[appInfo] IApplicationInfo.name must be a non-empty string | Set the name in getAppInfo()`
- `[appInfo] IApplicationInfo.version must be a string | Set the version in getAppInfo()`
- `[appInfo] IApplicationInfo.id must be a string | Set the id in getAppInfo(), or leave it out`
- `[LocalStorageKeys.scoped] IApplicationInfo.id is letters, digits, '.', '_' and '-', and not dots only`

- **Fix:** Return `{ name, version, description }` with a non-blank `name`, string `version`, and valid `id` (or omit `id`).

### A provider could not be built

Start errors (`postConfigure()` resolves data, auth, and i18n providers):
- `[ApplicationProvider.assertConfigured] '<key>' is not bound | Bind it in a @configuration() class (a @provide method for an options key) or in bindContext()`
- `[ApplicationProvider.assertConfigured] The providers could not be built: <reason> | Fix the binding the message names`

- **Fix:** Bind or fix the key named in the message.

### The auth options have no use toggle

Start error: `[ApplicationProvider.resolve] @app/application/options/auth has no use toggle | Bind { use: true, ...paths } to sign in, or { use: false } for an app with no sign-in`

- **Fix:** Bind `{ use: true, ...paths }` or `{ use: false }`.

### A custom auth provider has no auth options

Start error: `[ApplicationProvider.resolve] @app/application/auth/default holds an auth provider of the application, but @app/application/options/auth is not bound, so sign-in would be off and the provider ignored | Bind { use: true, ...paths } to use it, or { use: false } for an app with no sign-in`

- **Fix:** Bind `{ use: true, ...paths }` or `{ use: false }`.

### Sign-in is required but off

Start error: `[ApplicationProvider.resolve] isAuthRequired is true but sign-in is off | Bind CoreBindings.AUTH_PROVIDER_OPTIONS to { use: true }`

- **Fix:** Bind `CoreBindings.AUTH_PROVIDER_OPTIONS` to `{ use: true }`.

## Mount

`[features]` errors are in [Features](../../references/features#mount-order-and-conflict-checks).

### A route with access cannot be checked

Mount error: `[ArdorApplication] The route '<path>' has access, but sign-in is off, so nobody is asked who may open it | Turn sign-in on, or remove access from the route`

- **Fix:** Enable sign-in or remove `access` from the route.

### A route with auth use true has no sign-in

Mount error: `[ArdorApplication] The route '<path>' has auth: { use: true }, but sign-in is off, so nobody is asked to sign in | Turn sign-in on, or remove auth from the route to make it public`

- **Fix:** Enable sign-in, or remove `auth` only if the page should be public.

### requireAuth has no sign-in

Mount error: `[ArdorApplication] requireAuth is set, but sign-in is off | Turn sign-in on, or remove requireAuth to make the pages public`

- **Cause:** `requireAuth` is set with sign-in off and no `authProvider` prop. **Fix:** Enable sign-in, or pass the same boolean to `requireAuth` (only remove `requireAuth` if pages should be public).

### A route with access has no permission provider

Mount error: `[ArdorApplication] The route '<path>' has access, but no permission provider is bound, so every signed-in user would pass | Bind CoreBindings.PERMISSION_PROVIDER (RolePermissionProvider, or your own), or remove access from the route`

- **Fix:** Bind `CoreBindings.PERMISSION_PROVIDER` or remove `access`.

## Hooks

### A hook asks for a key nothing bound

Render error: `Binding key: <key> is not bounded in context! | A key derived from a class name (<namespace>.<ClassName>) changes when a minifier renames the class: resolve it by { target }, or pin it with binding: { namespace, key } on the class`

- **Fix:** Resolve by `{ target }`, confirm the class has a stereotype and named export, and list it in `artifacts()` or a feature before `start()`.

### A class has no recorded key

Render error: `[<hook>] No binding key is recorded on <Class> | Register it by stereotype (@service() and the rest) or by hand (service(), repository(), dataSource(), component(), bindingList()), or resolve it by { key }`

- **Fix:** Add a stereotype or register it in `bindContext()`.
