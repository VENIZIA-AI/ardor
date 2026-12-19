---
title: Runtime config
description: RuntimeConfig.get and getRequired read a value that a deployment changes without a rebuild.
---

# Runtime config

`RuntimeConfig` reads one configuration value that a deployment can change without a rebuild. `get` returns the runtime value from `window.__APP_CONFIG__` (the preset image writes it at container start from the `VITE_` variables), else the build-time one, else a default. `getRequired` is for a value the app cannot run without.

```typescript
import { RuntimeConfig } from '@venizia/ardor';

export const pageTitle: string = RuntimeConfig.get({
  key: 'VITE_PAGE_TITLE',
  defaultValue: 'Admin',
});

export const apiURL: string = RuntimeConfig.getRequired({ key: 'VITE_API_URL' });
```

A real app also passes `buildTimeEnv: import.meta.env`, so that `vite dev` reads `.env`. How the image writes the file is in [One image for every environment](../guides/get-started/create-a-project#one-image-for-every-environment).

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `key` | `string` | required | The variable name, for example `VITE_API_URL`. |
| `buildTimeEnv` | `Record<string, unknown>` | `undefined` | The build-time source, normally `import.meta.env`. |
| `defaultValue` | `string`, or the type `transform` returns | `undefined` | Used when neither source has a value; `transform` is then not called. `get` only. |
| `transform` | `(raw) => value` | `undefined` | Turns the value into a number, a boolean or another type. `raw` is `string | undefined` in `get` and `string` in `getRequired`. |

Only an own property of `__APP_CONFIG__` with text in it counts: an empty or blank string is unset, and a missing `__APP_CONFIG__` is not an error. A value that counts is returned as it is, not trimmed.

## What each method returns

- **`get`:** `string | undefined`, or `string` when you give a `defaultValue`. With a `transform`, the type the function returns. A `transform` that may return `undefined` or `null` needs a `defaultValue`, which then applies.
- **`getRequired`:** `string`, or the result of `transform`. It takes no `defaultValue`.

## Transform

```typescript
import { RuntimeConfig } from '@venizia/ardor';

const toPort = (raw: string): number | undefined => {
  const port = Number(raw);

  return Number.isInteger(port) ? port : undefined;
};

export const apiPort: number = RuntimeConfig.getRequired({
  key: 'VITE_API_PORT',
  transform: toPort,
});

export const isDebug: boolean = RuntimeConfig.get({
  key: 'VITE_DEBUG',
  transform: (raw) => {
    return raw === 'true';
  },
});
```

- **`get` with a `defaultValue`:** it returns the default for an unset value and does not call `transform`. Without a default, `transform` is called with `undefined`.
- **`get` for a set value:** it uses `defaultValue` when `transform` returns `undefined` or `null`.
- **`getRequired`:** it hands `transform` the string and throws when `transform` returns `undefined` or `null`.

## Errors

`getRequired` throws an `ApplicationError` from `@venizia/ignis-inversion` when the value is unset. A `transform` that throws, in either method, raises an error with `RUNTIME_CONFIG_INVALID_CODE`. Each message names the key and never a value, and the key is in `extra.key`. Detect the error by its code, not by its message:

```typescript
import { RUNTIME_CONFIG_REQUIRED_CODE, RuntimeConfig } from '@venizia/ardor';
import { ApplicationError } from '@venizia/ignis-inversion';

export const readMissingKey = (): unknown => {
  try {
    RuntimeConfig.getRequired({ key: 'VITE_API_URL' });
  } catch (error) {
    if (
      ApplicationError.isApplicationError(error) &&
      error.normalized.code === RUNTIME_CONFIG_REQUIRED_CODE
    ) {
      return error.extra?.key;
    }

    throw error;
  }

  return undefined;
};
```

| Constant | Value |
|---|---|
| `RUNTIME_CONFIG_REQUIRED_CODE` | `'ardor.runtime_config.required'` |
| `RUNTIME_CONFIG_INVALID_CODE` | `'ardor.runtime_config.invalid'` |
| `RUNTIME_CONFIG_GLOBAL` | `'__APP_CONFIG__'` |
