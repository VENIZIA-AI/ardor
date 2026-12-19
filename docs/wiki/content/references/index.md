---
title: API References
description: Technical API reference for ARDOR container classes, providers, binding keys, and React hooks.
---

# ARDOR API References

ARDOR structures ra-core applications inside an IGNIS inversion-of-control container. This reference catalogs the classes, interfaces, binding keys, and hooks of `@venizia/ardor-kernel`, `@venizia/ardor-react` and `@venizia/ardor-admin`, which `@venizia/ardor` re-exports. Runtime configuration (`RuntimeConfig.get` and `getRequired`), browser storage and the browser clipboard have their own sections below.

<div class="guide-cards">
<a href="./application" class="guide-card"><h3>Application</h3><p>Container lifecycle, configuration, and ArdorApplication component</p></a>
<a href="./binding-keys" class="guide-card"><h3>Binding Keys</h3><p>CoreBindings and LocalStorageKeys constants and resolution rules</p></a>
<a href="./data-provider" class="guide-card"><h3>Data Provider</h3><p>DefaultRestDataProvider, IDataProvider, and REST request mapping</p></a>
<a href="./auth-provider" class="guide-card"><h3>Auth Provider</h3><p>DefaultAuthProvider, DefaultAuthService, and credential handling</p></a>
<a href="./i18n" class="guide-card"><h3>Internationalization</h3><p>DefaultI18nProvider, translation bundles, and locale synchronization</p></a>
<a href="./network" class="guide-card"><h3>Network</h3><p>DefaultNetworkRequestService, headers, tracing, and 401 recovery</p></a>
<a href="./permission" class="guide-card"><h3>Permission</h3><p>IPermissionProvider contract and react-admin canAccess delegation</p></a>
<a href="./features" class="guide-card"><h3>Features</h3><p>Feature package definitions, configuration classes, and route mounting</p></a>
<a href="./repository" class="guide-card"><h3>Repository</h3><p>HTTPRepository and HTTPDataSource for resource-level operations</p></a>
<a href="./hooks" class="guide-card"><h3>Hooks</h3><p>Container resolution, Redux hooks, ra-core helpers, and UI utilities</p></a>
<a href="./testing" class="guide-card"><h3>Testing</h3><p>assertArdorApplicationBoots and fakes for browser APIs</p></a>
<a href="./types" class="guide-card"><h3>Types</h3><p>Kernel type aliases, const classes, path helpers, and options shapes</p></a>
</div>

## Framework Packages

| Piece | Package | Page |
|---|---|---|
| Application | `@venizia/ardor-kernel`, `@venizia/ardor-admin` | [Application](./application) |
| Binding keys | `@venizia/ardor-kernel` | [Binding keys](./binding-keys) |
| Data provider | `@venizia/ardor-admin` | [Data provider](./data-provider) |
| Auth provider | `@venizia/ardor-admin` | [Auth provider](./auth-provider) |
| Internationalization | `@venizia/ardor-admin` | [Internationalization](./i18n) |
| Network | `@venizia/ardor-kernel` | [Network](./network) |
| Permission | `@venizia/ardor-kernel`, `@venizia/ardor-admin` | [Permission](./permission) |
| Features | `@venizia/ardor-kernel`, `@venizia/ardor-admin` | [Features](./features) |
| Repository | `@venizia/ardor-kernel/repository`, `@venizia/ardor/repository` | [Repository](./repository) |
| Hooks | `@venizia/ardor-react`, `@venizia/ardor-admin` | [Hooks](./hooks) |
| Testing | `@venizia/ardor/testing`, `@venizia/ardor-kernel/testing` | [Testing](./testing) |
| Types | `@venizia/ardor-kernel` | [Types](./types) |
| Runtime config | `@venizia/ardor-kernel` | [Runtime config](#runtime-config) |
| Browser storage | `@venizia/ardor-kernel` | [Browser storage](#browser-storage) |
| Browser clipboard | `@venizia/ardor-kernel` | [Browser clipboard](#browser-clipboard) |

## Runtime config

`RuntimeConfig.get` reads one configuration value: the runtime one from `window.__APP_CONFIG__` (the preset image writes it at container start from the `VITE_` variables), else `buildTimeEnv` (pass `import.meta.env`), else `defaultValue`. Only a string with text in it counts (an empty or blank one is unset), and a missing `window.__APP_CONFIG__` is not an error. How the image writes the file is in [One image for every environment](../guides/get-started/create-a-project#one-image-for-every-environment).

| Option | Type | Default | Meaning |
|---|---|---|---|
| `key` | `string` | required | The variable name, for example `VITE_API_URL`. |
| `buildTimeEnv` | `Record<string, unknown>` | `undefined` | The build-time source, normally `import.meta.env`. |
| `defaultValue` | `string`, or the type `transform` returns | `undefined` | Used when neither source has a value; `transform` is then not called. `get` only. |
| `transform` | `(raw) => value` | `undefined` | Turns the value into a number, a boolean or another type. `raw` is `string \| undefined` in `get` and `string` in `getRequired`. |

`get` returns `string | undefined`, or a `string` when you give a `defaultValue`. `getRequired` is for a value the app cannot run without: it returns a `string` (or the result of `transform`), takes no `defaultValue`, and throws an `ApplicationError` from `@venizia/ignis-inversion` when the value is unset. Its message names the key and never a value. Detect it by code, not by message; the key is in `extra.key`:

```typescript
import { RUNTIME_CONFIG_REQUIRED_CODE, RuntimeConfig } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';

export const readMissingKey = (): unknown => {
  try {
    RuntimeConfig.getRequired({ key: 'VITE_API_URL' });
  } catch (error) {
    if (ApplicationError.isApplicationError(error) && error.normalized.code === RUNTIME_CONFIG_REQUIRED_CODE) {
      return error.extra?.key;
    }

    throw error;
  }

  return undefined;
};
```

With `transform`, the result has the type the function returns.

- **`get` with a `defaultValue`:** It returns the default for an unset value and does not call `transform`. Without a default, `transform` is called with `undefined`.
- **`get` for a set value:** It uses `defaultValue` when `transform` returns `undefined` or `null`.
- **`getRequired`:** It hands `transform` the string and throws when `transform` returns `undefined` or `null`.
- **A `transform` that throws,** in either method, raises an error with the code `RUNTIME_CONFIG_INVALID_CODE`. The key is in `extra.key`, and the value is never in the error.

```typescript
import { RuntimeConfig } from '@venizia/ardor';

const toPort = (raw: string): number | undefined => {
  const port = Number(raw);

  return Number.isInteger(port) ? port : undefined;
};

export const apiPort: number = RuntimeConfig.getRequired({ key: 'VITE_API_PORT', transform: toPort });
export const isDebug: boolean = RuntimeConfig.get({
  key: 'VITE_DEBUG',
  transform: (raw) => raw === 'true',
});
```

`RUNTIME_CONFIG_REQUIRED_CODE` is `'ardor.runtime_config.required'`, `RUNTIME_CONFIG_INVALID_CODE` is `'ardor.runtime_config.invalid'`, and `RUNTIME_CONFIG_GLOBAL` is `'__APP_CONFIG__'`.

## Browser storage

`BrowserStorage` reads and writes `localStorage` and `sessionStorage` outside React, and what the storage does never makes it throw: a missing area (a server), a blocked accessor (private mode), a quota error or text the codec cannot read gives the fallback or `false`. Only a prefix that is not a non-empty string throws, in `removeWhere` and in `keys`. Nothing touches `window` at import.

```typescript
import { BrowserStorage, StorageAreas } from '@venizia/ardor';

BrowserStorage.set({ key: '@app/prefs/theme', value: { mode: 'dark' } });
const theme = BrowserStorage.get({ key: '@app/prefs/theme', fallback: { mode: 'light' } });
BrowserStorage.remove({ key: '@app/prefs/theme', storage: StorageAreas.LOCAL });
```

| Method | Returns |
|---|---|
| `get({ key, fallback, storage?, codec? })` | the stored value, else `fallback` |
| `set({ key, value, storage?, codec? })` | `boolean` |
| `remove({ key, storage? })` | `boolean` |
| `keys({ storage?, prefix? })` | `Array<string>` |
| `removeWhere({ storage?, prefix })` | `number` |
| `subscribe({ key, storage?, listener })` | a function that stops it |

- **`get`:** Returns `fallback` when the key is missing, the accessor throws, or `decode` throws.
- **`set`:** `false` when nothing was stored: no area, a quota error, a value the codec cannot encode, or a key under `@app/auth/`.
- **`remove`:** `false` when the key was not removed, and for a key under `@app/auth/`.
- **`keys`:** The keys of the area, only those that start with `prefix` when it is given. `[]` where the area is missing or throws. A `prefix` that is given and is not a non-empty string throws; leave the option out to list every key. It lists the keys under `@app/auth/` too, because listing writes nothing.
- **`removeWhere`:** Removes every key that starts with `prefix` and returns how many it removed. `prefix` is required, and one that is not a non-empty string throws, so a call cannot clear a whole area, and a wrongly read name cannot pass for a sweep. A key under `@app/auth/` is never removed, as in `remove`, and is not counted. A key another tab removed after the listing still counts.
- **`subscribe`:** `listener({ isExternal })` runs after a `set`, `remove` or `removeWhere` through `BrowserStorage` (`isExternal` is `false`) and after another tab changes the key (`true`), so a listener can skip its own writes. A listener that takes no argument still works.

`storage` is `StorageAreas.LOCAL` (default, `local`) or `StorageAreas.SESSION` (`session`). `codec` is `{ encode(value): string; decode(text): TValue }`, JSON by default. With a `codec`, `fallback` may be of another type, such as `null` for "nothing is stored", and `get` returns either type.

### A bare string as the stored text

A key whose existing data is a bare string (`dark`, not `"dark"`) is not JSON, so the default codec cannot read it. `StorageCodec.text()` stores a string as it is. With `allowed`, the codec is typed by the list (`'light' | 'dark'` below), so a literal outside it is a compile error; a stored text outside the list gives the `fallback`, and a value outside it, passed past the types, returns `false` from `set` and leaves the storage as it was.

```typescript
import { BrowserStorage, StorageCodec } from '@venizia/ardor';

const THEME = StorageCodec.text({ allowed: ['light', 'dark'] });

BrowserStorage.set({ key: '@app/prefs/theme', value: 'dark', codec: THEME });
const theme = BrowserStorage.get({ key: '@app/prefs/theme', fallback: 'light', codec: THEME });
```

Create the codec once, outside a component: `useStoredState` asks for a stable `codec`. The error of a refused value names no value, because a stored text can be a token.

Keys are used as you give them. Two prefixes are yours:

- **`@app/prefs/<name>`** is for what outlives a sign-out (a theme, a sidebar width). `@app/prefs/locale` and `@app/prefs/<id>/locale` hold the chosen language of the i18n provider, so do not use those keys.
- **`@app/store/<name>`** (`LocalStorageKeys.PREFIX_STORE`) is for the data of the signed-in user. Sign-out removes it in `localStorage` and `sessionStorage`, so the next user does not see it. With an application `id`, only the keys under `@app/store/<id>/` are removed. Override `DefaultAuthProvider.clearStoredData` to change that.

Without an application `id`, the prefix is `@app/store/`, which starts every `@app/store/<id>/`, so the sign-out of such an application also removes the stored data of the others on the same origin. Give every application on an origin an `id` (see [Two applications on one origin](./binding-keys#two-applications-on-one-origin)).

Never write under `@app/auth/`: that prefix is the session, sign-out clears it, and `BrowserStorage` refuses it. The React side is [`useStoredState`](./hooks#usestoredstate).

## Browser clipboard

`BrowserClipboard` reads and writes the text on the clipboard of the browser from code outside React, such as a service or a toast action. Nothing throws or rejects: a refusal returns `false` or `undefined`. A refusal is any of these: no `navigator` (a server render), no `navigator.clipboard` (an insecure context, an old WebView), a denied permission, no user gesture, a document that is not focused. Nothing touches `navigator` at import.

```typescript
import { BrowserClipboard } from '@venizia/ardor';

const isCopied = await BrowserClipboard.writeText({ text: 'https://example.com/share/42' });
const pasted = await BrowserClipboard.readText();
```

| Method | Returns | Meaning |
|---|---|---|
| `writeText({ text })` | `Promise<boolean>` | `true` when the text is on the clipboard, `false` on any refusal. |
| `readText()` | `Promise<string \| undefined>` | The text, or `undefined` on any refusal. |

Reading needs a permission and a user gesture, and some browsers do not offer it, so `undefined` is a normal result.

There is no fallback to `document.execCommand('copy')`: it is deprecated and needs a DOM node, so a refusal returns `false` and the caller decides what to show. The helper logs nothing; [`useCopyToClipboard`](./hooks#usecopytoclipboard) calls it and keeps its warning.

## Find the Exact API

<div class="roadmap">
<div class="roadmap-stage">
  <div class="stage-header"><span class="stage-num">1</span><h4>Application</h4></div>
  <p><a href="./application">Application</a></p>
  <span class="stage-desc">Container setup, preConfigure bind order, and ArdorApplication root component</span>
</div>
<div class="roadmap-stage">
  <div class="stage-header"><span class="stage-num">2</span><h4>Binding Keys</h4></div>
  <p><a href="./binding-keys">Binding keys</a></p>
  <span class="stage-desc">CoreBindings container keys and LocalStorageKeys storage identifiers</span>
</div>
<div class="roadmap-stage">
  <div class="stage-header"><span class="stage-num">3</span><h4>Providers</h4></div>
  <p><a href="./data-provider">Data provider</a> → <a href="./auth-provider">Auth provider</a> → <a href="./i18n">Internationalization</a> → <a href="./network">Network</a> → <a href="./permission">Permission</a> → <a href="./features">Features</a></p>
  <span class="stage-desc">REST data mapping, authentication lifecycle, translation bundles, network transport, permissions, and features</span>
</div>
<div class="roadmap-stage">
  <div class="stage-header"><span class="stage-num">4</span><h4>Hooks</h4></div>
  <p><a href="./hooks">Hooks</a></p>
  <span class="stage-desc">Container dependency resolution, Redux hooks, and React UI utilities</span>
</div>
<div class="roadmap-stage">
  <div class="stage-header"><span class="stage-num">5</span><h4>Repositories and types</h4></div>
  <p><a href="./repository">Repository</a> → <a href="./types">Types</a></p>
  <span class="stage-desc">Resource-level HTTP repositories, data sources, and kernel type definitions</span>
</div>
</div>
