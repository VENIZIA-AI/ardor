---
title: Auto boot errors
description: Every message of the auto boot scan and the registration at start, with its cause and fix.
---

# Auto boot errors

Look up a message of [Auto boot](./auto-boot) here: what causes it and how to fix it. `<...>` stands for a value filled in at run time.

### `` [artifacts] <Application> did not register <n> decorated class(es): <names> | List them in artifacts() (AutoArtifacts lists the classes of this package's src) or register them by hand; a class of another application on the same page is listed too ``

- **Cause:** The application never listed those decorated classes, so nothing is bound for them. When it registered something, the names are usually classes of another application on the same page.
- **Fix:** Return `AutoArtifacts` (or an index, or a group) from `artifacts()`, add `IgnisArtifactsVitePlugin.create()` to `plugins` in `vite.config.ts`, or register the class by hand in `bindContext()`. A remote lists `[AutoArtifacts]` of its own `src`, like the host.

### `` [ArtifactGroup] '<application>' resolved to no class ``

- **Cause:** `artifacts()` returned a group that holds no classes, which happens when the plugin did not run on the file that defines it.
- **Fix:** Add `IgnisArtifactsVitePlugin.create()` to `plugins` in `vite.config.ts`, return `AutoArtifacts` from `artifacts()`, and define a group in a file the build reaches with `ArtifactGroup.define({ folder: '<name>' })` or `ArtifactGroup.application()`.

### `` [ArtifactScanner] <file> | class <Class> carries <n> stereotypes (<list>) - one class is one artifact ``

- **Cause:** A class wears two stereotypes.
- **Fix:** Keep one. A class that is both a service and a repository is two classes.

### `` [MISSING_EXPORT] "<Class>" is not exported by "<file>" ``

- **Cause:** The scanner found the class by its own name, but the file exports it under another name (`export { Clock as Alias }`).
- **Fix:** Export the class under its own name: `export class <Class> {}`.

### `` Skipped <Class> in <file> | abstract` and `Skipped <Class> in <file> | not a named export ``

- **Cause:** The class is abstract, or it is a default export or has no `export`: the scanner leaves it out.
- **Fix:** Make it a concrete class with a named export, or leave it out on purpose.

### `` [IgnisArtifactsPlugin] <dir> has no src directory (<path>) | Auto artifacts scan the src beside the package.json of the entry module; pass IgnisArtifactsPlugin.create({ root }), or use ArtifactGroup.application() in the application's own source ``

- **Cause:** The scan root does not exist: there is no `src` beside the `package.json`, or `root` points at a folder that is not there.
- **Fix:** Pass the folder: `IgnisArtifactsVitePlugin.create({ root: 'src' })`.

### `` [IgnisArtifactsPlugin] An ArtifactGroup call at <file>:<line> cannot be rewritten | <reason> - write ArtifactGroup.define({ folder: '<name>' }) or ArtifactGroup.application() with the class imported under its own name ``

- **Cause:** The plugin could not read the call: `ArtifactGroup` is imported under another name, the argument is not an object literal, or `folder` is not a string literal.
- **Fix:** Write the call as the message says.

### `` [IgnisArtifactsPlugin] ArtifactGroup '<folder>' resolved to no class | <file> - check the folder name and that its classes carry a stereotype decorator ``

- **Cause:** No decorated class sits under a folder of that name in the package of the file.
- **Fix:** Fix the folder name, or add a stereotype to the classes.

### `` [@venizia/ignis-boot/auto] The application artifacts are resolved when artifacts are registered | A function that walks configs.artifacts must pass a group through untouched (check `isArtifactGroup`) instead of reading its kinds ``

- **Cause:** Code read `.services` (or another kind) off a group such as `AutoArtifacts`.
- **Fix:** Do not read the kinds of what `artifacts()` returns; the application resolves them at start.

### `` [registerArtifacts] Two classes derive the binding key '<key>' from their class name, and the second would silently replace the first | A minified build renames classes - pin 'binding: { namespace, key }' or build with names kept (keepNames). A module evaluated twice by hot reload does the same - set 'bootChecks.allowDerivedKeyCollision' in that development setup ``

- **Cause:** Two classes of one name in two files.
- **Fix:** Rename one, or pin the key: `@service({ binding: { namespace: 'services', key: 'billing' } })`.

### `` [<caller>] '<B>' and '<A>' both end on '<key>', and at least one of them pins it | Two different classes must not share a pinned binding key; a subclass may pin its parent's key to override it ``

- **Cause:** Two different classes pin the same `binding: { namespace, key }`, or one pins the key the other derives from its name.
- **Fix:** Give one of them another key, leave one out with `when`, or make the replacement extend the class it replaces (`class FakeEmail extends EmailService`). To replace a class whatever it is, bind it in `bindContext()`: `this.bind({ key: BindingKey.build<unknown>({ key: 'services.EmailService' }) }).toClass(FakeEmail)`.

### `` [ArtifactIndexHelper] the `when` of <Class> threw | <reason> ``

- **Cause:** A `when` threw while `start()` was checking the index.
- **Fix:** Return a boolean, or a promise of one, from `when`; return `false` to leave the class out, and do not throw. A `when` may be async. Or bind the class by hand in `bindContext()`.

### `` [registerArtifacts] '<key>' is held by <Class> with allowOverride false, and <Other> would replace it | Give one of them another key, or bind the intended one in bindContext() ``

- **Cause:** A class declared `allowOverride: false`, by hand or by stereotype, holds the key, and another class (a subclass included) registers under it.
- **Fix:** Give one of them another key, or bind the intended class in `bindContext()` with `this.bind`. Registering the same class again does not throw.

### `` [bindingList] '<key>' is held by <Class> with allowOverride false, and bindingList() would replace it with <Other> | Bind it in bindContext() to override on purpose, or drop allowOverride: false ``

- **Cause:** `bindingList()` names a key held by a class declared `allowOverride: false`.
- **Fix:** Override it in `bindContext()`, or drop `allowOverride: false`.

### `` [start] <Name> was already started | A start that failed leaves the application half bound too: create a new instance to start again ``

- **Cause:** `start()` was called a second time on one instance, or after a first call that threw.
- **Fix:** Create a new application instance.

### `` [sortConfigurationsTopologically][<Class>] Declared 'after' dependency '<Name>' is not registered as a configuration ``

- **Cause:** The `after` of a configuration names a class that is not a registered configuration (not listed, left out by `when`, or not a configuration).
- **Fix:** Register the named configuration, or remove it from `after`.

### `` [sortConfigurationsTopologically] Dependency cycle detected in configurations: <A>, <B> ``

- **Cause:** The `after` lists of the named configurations lead back to each other.
- **Fix:** Break the cycle: remove one `after` entry.

### `` Binding key: <key> is not bounded in context! | A key derived from a class name (<namespace>.<ClassName>) changes when a minifier renames the class: resolve it by { target }, or pin it with binding: { namespace, key } on the class ``

- **Cause:** A hook asked for a key that nothing bound: a typo, a class first imported after `start()`, or a class that no `artifacts()` or feature lists.
- **Fix:** Resolve the class by `{ target }`, check the class has a stereotype and a named export, and that `artifacts()` or a feature lists it before `start()`.

### `` [<hook>] No binding key is recorded on <Class> | Register it by stereotype (@service() and the rest) or by hand (service(), repository(), dataSource(), component(), bindingList()), or resolve it by { key } ``

- **Cause:** The class has no stereotype and was not registered by hand.
- **Fix:** Add the stereotype or register it in `bindContext()`.
