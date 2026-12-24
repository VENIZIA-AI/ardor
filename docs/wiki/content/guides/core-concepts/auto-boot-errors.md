---
title: Auto boot errors
description: Every message of the auto boot scan, start registration, mount checks, and hooks, with its cause and fix.
---

# Auto boot errors

Look up a message from [Auto boot](./auto-boot) here. `<...>` stands for a runtime value. Most messages already include a `| <fix>` hint; notes below are added only where extra context helps.

## Build

### A class carries two stereotypes

Build error: `[ArtifactScanner] <file> | class <Class> carries <n> stereotypes (<types>) - one class is one artifact`

Keep one stereotype per class; split the class if it serves two roles.

### A class is skipped: abstract

Build warning: `Skipped <Class> in <file> | abstract`

Abstract classes are skipped. Make it concrete if it must be registered.

### A class is skipped: not a named export

Build warning: `Skipped <Class> in <file> | not a named export`

Export the class by name (`export class <Class> {}`) instead of a default or unexported declaration.

### A class is skipped: its decorator cannot be read

Build warnings:
- `Skipped <Class> in <file> | its decorator comes from an ArtifactTypes.define the scanner cannot read: <reason>`
- `Skipped <Class> in <file> | @injectable type is not a literal or ArtifactTypes.<NAME>`

Happens when `ArtifactTypes.define` lives outside scanned source (such as a built package) or `@injectable` uses a non-literal type. Define it in scanned source or register in `bindContext()`.

### A class is not exported under its own name

Build error: `[MISSING_EXPORT] "<Class>" is not exported by "<file>"`

Avoid aliased exports (`export { Clock as Alias }`); export the class under its own name.

### The scan root has no src folder

Build error: `[IgnisArtifactsPlugin] <dir> has no src directory (<path>) | Auto artifacts scan the src beside the package.json of the entry module; pass IgnisArtifactsPlugin.create({ root }), or use ArtifactGroup.application() in the application's own source`

In Vite, pass `IgnisArtifactsVitePlugin.create({ root: 'src' })`.

### An ArtifactGroup call cannot be rewritten

Build error: `[IgnisArtifactsPlugin] An ArtifactGroup call at <file>:<line> cannot be rewritten | <reason> - write ArtifactGroup.define({ folder: '<name>' }) or ArtifactGroup.application() with the class imported under its own name`

Triggered by an aliased `ArtifactGroup` import, non-object argument, or non-literal `folder`.

### A folder of ArtifactGroup holds no class (build)

Build error: `[IgnisArtifactsPlugin] ArtifactGroup '<folder>' resolved to no class | <file> - check the folder name and that its classes carry a stereotype decorator`

`<folder>` is `<application>` for `ArtifactGroup.application()`.

## Start

Manual methods (`service()`, `repository()`, `dataSource()`, `component()`) throw the same errors as `artifacts()`.

### The application did not register decorated classes

Start warning (if nothing was registered) or debug line (otherwise): `[artifacts] <Application> did not register <n> decorated class(es): <names> | List them in artifacts() (AutoArtifacts lists the classes of this package's src) or register them by hand; a class of another application on the same page is listed too`

Ensure `IgnisArtifactsVitePlugin.create()` is in `vite.config.ts` and `artifacts()` returns `AutoArtifacts`, or register the classes in `bindContext()`.

### An ArtifactGroup holds no class (start)

Start error: `[ArtifactGroup] '<folder>' resolved to no class | Defined in <module> - check the folder name and that its classes carry a stereotype decorator`

The Vite plugin did not transform the file defining the group (`<folder>` is `<application>` for `ArtifactGroup.application()`).

### Code read a category of a group

Start error: ``[@venizia/ignis-boot/auto] The application artifacts are resolved when artifacts are registered | A function that walks configs.artifacts must pass a group through untouched (check `isArtifactGroup`) instead of reading its categories``

Do not read `.services` or other categories off `artifacts()` (`[ArtifactGroup]` prefix for `ArtifactGroup.define`).

### Two classes derive one key

Start error: `[registerArtifacts] Two classes derive the binding key '<key>' from their class name, and the second would silently replace the first | A minified build renames classes - pin 'binding: { namespace, key }' or build with names kept (keepNames). A module evaluated twice by hot reload does the same - set 'bootChecks.allowDerivedKeyCollision' in that development setup`

Caused by duplicate class names, minifier renaming, or HMR double evaluation.

### Two classes pin one key

Start error: `[<caller>] '<B>' and '<A>' both end on '<key>', and at least one of them pins it | Two different classes must not share a pinned binding key; a subclass may pin its parent's key to override it`

Or filter one out with `when`, or override in `bindContext()`.

### A when function threw

Start error: ``[ArtifactIndexHelper] the `when` of <Class> threw | <reason>``

Conditional index entries read `a conditional index entry`. Return `false` instead of throwing.

### A key is held with allowOverride false (registration)

Start error: `[registerArtifacts] '<key>' is held by <Class> with allowOverride false, and <Other> would replace it | Give one of them another key, or bind the intended one in bindContext()`

Blocks even subclasses. Re-registering the same class passes.

### A key is held with allowOverride false (bindingList)

Start error: `[bindingList] '<key>' is held by <Class> with allowOverride false, and bindingList() would replace it with <Other> | Bind it in bindContext() to override on purpose, or drop allowOverride: false`

### The application was started twice

Start error: `[start] <Name> was already started | A start that failed leaves the application half bound too: create a new instance to start again`

### A configuration waits for one that is not registered

Start error: `[sortConfigurationsTopologically][<Class>] Declared 'after' dependency '<Name>' is not registered as a configuration`

The `after` target is missing, filtered by `when`, or lacks `@configuration()`.

### Configurations wait for each other

Start error: `[sortConfigurationsTopologically] Dependency cycle detected in configurations: <A>, <B>`

### A registration by hand found the key taken

Start error: `[<caller>] Binding key already registered: '<key>' | 'allowOverride: false' was set and this key collides with an existing binding | Use a distinct 'opts.binding' key, or drop 'allowOverride: false' if overriding is intentional`

When `bootChecks.binding.allowOverride` is `false`, the reason reads instead: `'bootChecks.binding.allowOverride' is false and this key collides with an existing binding | Use a distinct 'opts.binding' key, or set 'allowOverride: true' on this registration if overriding is intentional`. Re-registering the same class passes.

### A feature lists a class that is not a configuration

Start error: `[features] '<name>' lists <Class> in configurations, which is not a @configuration() class | Decorate it with @configuration()`

### The application info is wrong

Start errors (only `APPLICATION_INSTANCE` is bound when these throw):
- `[appInfo] getAppInfo() must return an object | Return { name, version, description }`
- `[appInfo] IApplicationInfo.name must be a non-empty string | Set the name in getAppInfo()`
- `[appInfo] IApplicationInfo.version must be a string | Set the version in getAppInfo()`
- `[appInfo] IApplicationInfo.id must be a string | Set the id in getAppInfo(), or leave it out`
- `[LocalStorageKeys.scoped] IApplicationInfo.id is letters, digits, '.', '_' and '-', and not dots only`

### A provider could not be built

Start errors (`postConfigure()` resolves data, auth, and i18n providers):
- `[ApplicationProvider.assertConfigured] '<key>' is not bound | Bind it in a @configuration() class (a @provide method for an options key) or in bindContext()`
- `[ApplicationProvider.assertConfigured] The providers could not be built: <reason> | Fix the binding the message names`

### The auth options have no use toggle

Start error: `[ApplicationProvider.resolve] @app/application/options/auth has no use toggle | Bind { use: true, ...paths } to sign in, or { use: false } for an app with no sign-in`

### A custom auth provider has no auth options

Start error: `[ApplicationProvider.resolve] @app/application/auth/default holds an auth provider of the application, but @app/application/options/auth is not bound, so sign-in would be off and the provider ignored | Bind { use: true, ...paths } to use it, or { use: false } for an app with no sign-in`

### Sign-in is required but off

Start error: `[ApplicationProvider.resolve] isAuthRequired is true but sign-in is off | Bind CoreBindings.AUTH_PROVIDER_OPTIONS to { use: true }`

## Mount

Mount-time `[features]` errors are in [Features](../../references/features#mount-order-and-conflict-checks).

### A route with access cannot be checked

Mount error: `[ArdorApplication] The route '<path>' has access, but sign-in is off, so nobody is asked who may open it | Turn sign-in on, or remove access from the route`

### A route with auth use true has no sign-in

Mount error: `[ArdorApplication] The route '<path>' has auth: { use: true }, but sign-in is off, so nobody is asked to sign in | Turn sign-in on, or remove auth from the route to make it public`

### requireAuth has no sign-in

Mount error: `[ArdorApplication] requireAuth is set, but sign-in is off | Turn sign-in on, or remove requireAuth to make the pages public`

Thrown when `requireAuth` is `true` with sign-in off and no `authProvider` prop.

### A route with access has no permission provider

Mount error: `[ArdorApplication] The route '<path>' has access, but no permission provider is bound, so every signed-in user would pass | Bind CoreBindings.PERMISSION_PROVIDER (RolePermissionProvider, or your own), or remove access from the route`

## Hooks

### A hook asks for a key nothing bound

Render error: `Binding key: <key> is not bounded in context! | A key derived from a class name (<namespace>.<ClassName>) changes when a minifier renames the class: resolve it by { target }, or pin it with binding: { namespace, key } on the class`

If resolving a class, confirm it has a stereotype, is a named export, and is listed in `artifacts()` or a feature before `start()`.

### A class has no recorded key

Render error: `[<hook>] No binding key is recorded on <Class> | Register it by stereotype (@service() and the rest) or by hand (service(), repository(), dataSource(), component(), bindingList()), or resolve it by { key }`
