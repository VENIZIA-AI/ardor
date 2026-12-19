---
title: Auto boot errors
description: Every message of the auto boot scan and the registration at start, with its cause and fix.
---

# Auto boot errors

Look up a message of [Auto boot](./auto-boot) here: what causes it and how to fix it. `<...>` stands for a value filled in at run time. Each entry shows the whole message, so you can search this page for the words you see.

## Build

The scan and the plugin report these while the app builds.

### A class carries two stereotypes

**Build error**

```text
[ArtifactScanner] <file> | class <Class> carries <n> stereotypes (<types>) - one class is one artifact
```

- **Cause:** A class wears two stereotypes.
- **Fix:** Keep one. A class that is both a service and a repository is two classes.

### A class is skipped: abstract

**Build warning, not an error**

```text
Skipped <Class> in <file> | abstract
```

- **Cause:** The class is abstract, so the scanner leaves it out.
- **Fix:** Make it a concrete class, or leave it out on purpose.

### A class is skipped: not a named export

**Build warning, not an error**

```text
Skipped <Class> in <file> | not a named export
```

- **Cause:** The class is a default export or has no `export`, so the scanner leaves it out.
- **Fix:** Give it a named export: `export class <Class> {}`.

### A class is skipped: its decorator cannot be read

**Build warning, not an error**

```text
Skipped <Class> in <file> | its decorator comes from an ArtifactTypes.define the scanner cannot read: <reason>
Skipped <Class> in <file> | @injectable type is not a literal or ArtifactTypes.<NAME>
```

- **Cause:** The class wears a decorator of an artifact type you defined with `ArtifactTypes.define`, or `@injectable` with a type the scanner cannot read: the type is not a literal, or the definition is in a built package.
- **Fix:** Define the type in source the scan reaches, with a literal `type`, or register the class by hand in `bindContext()`.

### A class is not exported under its own name

**Build error**

```text
[MISSING_EXPORT] "<Class>" is not exported by "<file>"
```

- **Cause:** The scanner found the class by its own name, but the file exports it under another name (`export { Clock as Alias }`). The bundler (Rolldown) writes this message while it builds the generated index.
- **Fix:** Export the class under its own name: `export class <Class> {}`.

### The scan root has no src folder

**Build error**

```text
[IgnisArtifactsPlugin] <dir> has no src directory (<path>) | Auto artifacts scan the src beside the package.json of the entry module; pass IgnisArtifactsPlugin.create({ root }), or use ArtifactGroup.application() in the application's own source
```

- **Cause:** The scan root does not exist: there is no `src` beside the `package.json`, or `root` points at a folder that is not there.
- **Fix:** Pass the folder: `IgnisArtifactsVitePlugin.create({ root: 'src' })`.

### An ArtifactGroup call cannot be rewritten

**Build error**

```text
[IgnisArtifactsPlugin] An ArtifactGroup call at <file>:<line> cannot be rewritten | <reason> - write ArtifactGroup.define({ folder: '<name>' }) or ArtifactGroup.application() with the class imported under its own name
```

- **Cause:** The plugin could not read the call: `ArtifactGroup` is imported under another name, the argument is not an object literal, or `folder` is not a string literal.
- **Fix:** Write the call as the message says.

### A folder of ArtifactGroup holds no class (build)

**Build error**

```text
[IgnisArtifactsPlugin] ArtifactGroup '<folder>' resolved to no class | <file> - check the folder name and that its classes carry a stereotype decorator
```

- **Cause:** No decorated class sits under a folder of that name in the package of the file. `<folder>` reads `<application>` for `ArtifactGroup.application()`.
- **Fix:** Fix the folder name, or add a stereotype to the classes.

## Start

`start()` reports these while it registers the classes. A registration by hand (`this.service()`, `this.repository()`, `this.dataSource()`, `this.component()`) throws the same errors as `artifacts()`.

### The application did not register decorated classes

**Start warning when nothing at all was registered, a debug line otherwise**

```text
[artifacts] <Application> did not register <n> decorated class(es): <names> | List them in artifacts() (AutoArtifacts lists the classes of this package's src) or register them by hand; a class of another application on the same page is listed too
```

- **Cause:** The application never listed those decorated classes, so nothing is bound for them. When it registered something, the names are usually classes of another application on the same page.
- **Fix:** Return `AutoArtifacts` (or an index, or a group) from `artifacts()`, add `IgnisArtifactsVitePlugin.create()` to `plugins` in `vite.config.ts`, or register the class by hand in `bindContext()`. A remote lists `[AutoArtifacts]` of its own `src`, like the host.

### An ArtifactGroup holds no class (start)

**Start error**

```text
[ArtifactGroup] '<folder>' resolved to no class | Defined in <module> - check the folder name and that its classes carry a stereotype decorator
```

- **Cause:** `artifacts()` returned a group that holds no classes, which happens when the plugin did not run on the file that defines it. `<folder>` reads `<application>` for `ArtifactGroup.application()`.
- **Fix:** Add `IgnisArtifactsVitePlugin.create()` to `plugins` in `vite.config.ts`, return `AutoArtifacts` from `artifacts()`, and define a group in a file the build reaches with `ArtifactGroup.define({ folder: '<name>' })` or `ArtifactGroup.application()`.

### Code read a category of a group

**Start error**

```text
[@venizia/ignis-boot/auto] The application artifacts are resolved when artifacts are registered | A function that walks configs.artifacts must pass a group through untouched (check `isArtifactGroup`) instead of reading its categories
```

- **Cause:** Code read a category (`.services` or another) off a group such as `AutoArtifacts`. A group from `ArtifactGroup.define` throws the same message, starting with `[ArtifactGroup]`.
- **Fix:** Do not read the categories of what `artifacts()` returns; the application resolves them at start.

### Two classes derive one key

**Start error**

```text
[registerArtifacts] Two classes derive the binding key '<key>' from their class name, and the second would silently replace the first | A minified build renames classes - pin 'binding: { namespace, key }' or build with names kept (keepNames). A module evaluated twice by hot reload does the same - set 'bootChecks.allowDerivedKeyCollision' in that development setup
```

- **Cause:** Two classes share a name, in two files or because a minifier renamed them. A module that hot reload evaluates twice does the same.
- **Fix:** Rename one, pin the key (`@service({ binding: { namespace: 'services', key: 'billing' } })`) or build with class names kept. In a development setup with hot reload, set `bootChecks.allowDerivedKeyCollision`.

### Two classes pin one key

**Start error**

```text
[<caller>] '<B>' and '<A>' both end on '<key>', and at least one of them pins it | Two different classes must not share a pinned binding key; a subclass may pin its parent's key to override it
```

- **Cause:** Two different classes pin the same `binding: { namespace, key }`, or one pins the key the other derives from its name.
- **Fix:** Give one of them another key, leave one out with `when`, or make the replacement extend the class it replaces (`class FakeEmail extends EmailService`). To replace a class whatever it is, bind it in `bindContext()`: `this.bind({ key: BindingKey.build<unknown>({ key: 'services.EmailService' }) }).toClass(FakeEmail).setScope(BindingScopes.SINGLETON)`.

### A when function threw

**Start error**

```text
[ArtifactIndexHelper] the `when` of <Class> threw | <reason>
```

- **Cause:** A `when` threw while `start()` was checking the index. The message ends with the reason it threw. A conditional index entry reads `a conditional index entry` in place of the class.
- **Fix:** Return a boolean, or a promise of one, from `when`; return `false` to leave the class out, and do not throw. Or bind the class by hand in `bindContext()`.

### A key is held with allowOverride false (registration)

**Start error**

```text
[registerArtifacts] '<key>' is held by <Class> with allowOverride false, and <Other> would replace it | Give one of them another key, or bind the intended one in bindContext()
```

- **Cause:** A class declared `allowOverride: false`, by hand or by stereotype, holds the key, and another class (a subclass included) registers under it.
- **Fix:** Give one of them another key, or bind the intended class in `bindContext()` with `this.bind`. Registering the same class again does not throw.

### A key is held with allowOverride false (bindingList)

**Start error**

```text
[bindingList] '<key>' is held by <Class> with allowOverride false, and bindingList() would replace it with <Other> | Bind it in bindContext() to override on purpose, or drop allowOverride: false
```

- **Cause:** `bindingList()` names a key held by a class declared `allowOverride: false`.
- **Fix:** Override it in `bindContext()`, or drop `allowOverride: false`.

### The application was started twice

**Start error**

```text
[start] <Name> was already started | A start that failed leaves the application half bound too: create a new instance to start again
```

- **Cause:** `start()` was called a second time on one instance, or after a first call that threw.
- **Fix:** Create a new application instance.

### A configuration waits for one that is not registered

**Start error**

```text
[sortConfigurationsTopologically][<Class>] Declared 'after' dependency '<Name>' is not registered as a configuration
```

- **Cause:** The `after` of a configuration names a class that is not a registered configuration (not listed, left out by `when`, or not a configuration).
- **Fix:** Register the named configuration, or remove it from `after`.

### Configurations wait for each other

**Start error**

```text
[sortConfigurationsTopologically] Dependency cycle detected in configurations: <A>, <B>
```

- **Cause:** The `after` lists of the named configurations lead back to each other.
- **Fix:** Break the cycle: remove one `after` entry.

### A registration by hand found the key taken

**Start error**

```text
[<caller>] Binding key already registered: '<key>' | 'allowOverride: false' was set and this key collides with an existing binding | Use a distinct 'opts.binding' key, or drop 'allowOverride: false' if overriding is intentional
```

- **Cause:** `this.service()`, `this.repository()`, `this.dataSource()` or `this.component()` was called with `allowOverride: false` (or the stereotype set it), and the key is already bound. With `bootChecks.binding.allowOverride` set to `false`, the message gives that reason instead. When an earlier registration locked the key with `allowOverride: false`, "A key is held with allowOverride false (registration)" applies instead. Registering the same class declaration again does not throw.
- **Fix:** Use a distinct key with `binding`, or drop `allowOverride: false` when replacing the binding is on purpose.

### The application info is wrong

**Start error**

```text
[appInfo] getAppInfo() must return an object | Return { name, version, description }
[appInfo] IApplicationInfo.name must be a non-empty string | Set the name in getAppInfo()
[appInfo] IApplicationInfo.version must be a string | Set the version in getAppInfo()
[appInfo] IApplicationInfo.id must be a string | Set the id in getAppInfo(), or leave it out
[LocalStorageKeys.scoped] IApplicationInfo.id is letters, digits, '.', '_' and '-', and not dots only
```

- **Cause:** `getAppInfo()` returned something `start()` rejects. Only `APPLICATION_INSTANCE` is bound by then: the defaults, artifacts, features, `bindingList()` and `bindContext()` are not.
- **Fix:** Return `{ name, version, description }` with a non-blank `name`, a string `version` and, when there is an `id`, letters, digits, `.`, `_` and `-`, and not dots only.

### A provider could not be built

**Start error**

```text
[ApplicationProvider.assertConfigured] '<key>' is not bound | Bind it in a @configuration() class (a @provide method for an options key) or in bindContext()
[ApplicationProvider.assertConfigured] The providers could not be built: <reason> | Fix the binding the message names
```

- **Cause:** `postConfigure()` of `BaseArdorApplication` resolves the data, auth and i18n providers, and a provider or options binding is missing, lacks its `use` toggle or threw while it was built. `ArdorApplication` resolves them again when it mounts.
- **Fix:** Bind the key the message names, as it says.
### The auth options have no use toggle

**Start error**

```text
[ApplicationProvider.resolve] @app/application/options/auth has no use toggle | Bind { use: true, ...paths } to sign in, or { use: false } for an app with no sign-in
```

- **Cause:** `AUTH_PROVIDER_OPTIONS` is bound without the `use` toggle, as an application written before it does.
- **Fix:** Bind `{ use: true, ...paths }` to sign in, or `{ use: false }` for an application with no sign-in.

### A custom auth provider has no auth options

**Start error**

```text
[ApplicationProvider.resolve] @app/application/auth/default holds an auth provider of the application, but @app/application/options/auth is not bound, so sign-in would be off and the provider ignored | Bind { use: true, ...paths } to use it, or { use: false } for an app with no sign-in
```

- **Cause:** Your own auth provider is bound under `DEFAULT_AUTH_PROVIDER`, and `AUTH_PROVIDER_OPTIONS` is unbound, so sign-in would be off and the provider dropped.
- **Fix:** Bind `{ use: true, ...paths }` to use it, or `{ use: false }` for an application with no sign-in.

### Sign-in is required but off

**Start error**

```text
[ApplicationProvider.resolve] isAuthRequired is true but sign-in is off | Bind CoreBindings.AUTH_PROVIDER_OPTIONS to { use: true }
```

- **Cause:** `ApplicationProvider.assertConfigured` was called with `isAuthRequired: true`, and sign-in is unbound or `{ use: false }`.
- **Fix:** Bind `CoreBindings.AUTH_PROVIDER_OPTIONS` to `{ use: true }`.

## Mount

`ArdorApplication` reports these when it mounts, before the first page renders. The `[features]` messages are in [Features](../../references/features#mount-order-and-conflict-checks).

### A route with access cannot be checked

**Mount error**

```text
[ArdorApplication] The route '<path>' has access, but sign-in is off, so nobody is asked who may open it | Turn sign-in on, or remove access from the route
```

- **Cause:** `ArdorApplication` mounts a route with `access`, but `AUTH_PROVIDER_OPTIONS` is unbound or `{ use: false }`, so no auth provider exists to ask.
- **Fix:** Turn sign-in on, or remove `access` from the route.

### A route with auth use true has no sign-in

**Mount error**

```text
[ArdorApplication] The route '<path>' has auth: { use: true }, but sign-in is off, so nobody is asked to sign in | Turn sign-in on, or remove auth from the route to make it public
```

- **Cause:** `ArdorApplication` mounts a route with `auth: { use: true }`, but `AUTH_PROVIDER_OPTIONS` is unbound or `{ use: false }`, so no auth provider exists to ask. The route needs no permission provider.
- **Fix:** Turn sign-in on. Or remove `auth` from the route, but only if everyone may open the page: the route is then public.

### requireAuth has no sign-in

**Mount error**

```text
[ArdorApplication] requireAuth is set, but sign-in is off, so nobody is asked to sign in | Turn sign-in on, or remove requireAuth to make the pages public
```

- **Cause:** `ArdorApplication` mounts with `requireAuth`, but `AUTH_PROVIDER_OPTIONS` is unbound or `{ use: false }` and no `authProvider` prop is passed, so no auth provider exists to ask. This holds for every page, resources included.
- **Fix:** Turn sign-in on. Or remove `requireAuth`, but only if everyone may open the pages: they are then public. An application that turns sign-in off in tests passes `requireAuth` from the same switch.

### A route with access has no permission provider

**Mount error**

```text
[ArdorApplication] The route '<path>' has access, but no permission provider is bound, so every signed-in user would pass | Bind CoreBindings.PERMISSION_PROVIDER (RolePermissionProvider, or your own), or remove access from the route
```

- **Cause:** Sign-in is on, but nothing is bound under `CoreBindings.PERMISSION_PROVIDER`, so the auth provider has no `canAccess`.
- **Fix:** Bind a permission provider, or remove `access` from the route.

## Hooks

A hook such as `useService` reports these when it renders.

### A hook asks for a key nothing bound

**Render error**

```text
Binding key: <key> is not bounded in context! | A key derived from a class name (<namespace>.<ClassName>) changes when a minifier renames the class: resolve it by { target }, or pin it with binding: { namespace, key } on the class
```

- **Cause:** A hook asked for a key that nothing bound: a typo, a class first imported after `start()`, or a class that no `artifacts()` or feature lists.
- **Fix:** Resolve the class by `{ target }`, check the class has a stereotype and a named export, and that `artifacts()` or a feature lists it before `start()`.

### A class has no recorded key

**Render error**

```text
[<hook>] No binding key is recorded on <Class> | Register it by stereotype (@service() and the rest) or by hand (service(), repository(), dataSource(), component(), bindingList()), or resolve it by { key }
```

- **Cause:** The class has no stereotype and was not registered by hand.
- **Fix:** Add the stereotype or register it in `bindContext()`.
