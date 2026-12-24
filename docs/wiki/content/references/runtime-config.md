---
title: Runtime config
description: RuntimeConfig.get and getRequired read a value that a deployment changes without a rebuild.
---

# Runtime config

`RuntimeConfig` reads a value a deployment can change without rebuilding: first from `window.__APP_CONFIG__` (written at container start from `VITE_` variables), then from `buildTimeEnv` (`import.meta.env`), then from `defaultValue`. See [One image for every environment](../guides/get-started/create-a-project#one-image-for-every-environment) for how the container writes `config.js`.

```typescript
import { RuntimeConfig } from '@venizia/ardor';

export const pageTitle: string = RuntimeConfig.get({
  key: 'VITE_PAGE_TITLE',
  defaultValue: 'Admin',
});

export const apiURL: string = RuntimeConfig.getRequired({ key: 'VITE_API_URL' });
```

A real app also passes `buildTimeEnv: import.meta.env`, so that `vite dev` reads `.env`.

## Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `key` | `string` | required | Variable name (for example `VITE_API_URL`) |
| `buildTimeEnv` | `Record<string, unknown>` | `undefined` | Build-time fallback, normally `import.meta.env` |
| `defaultValue` | `string`, or `transform` return type | `undefined` | Used when neither source has a value (`get` only) |
| `transform` | `(raw) => value` | `undefined` | Converts the raw value; `raw` is `string \| undefined` in `get` and `string` in `getRequired` |

Only own properties with non-blank text count (`toString` and `constructor` are ignored, and empty or whitespace-only strings count as unset). Values are returned as written without trimming, and a missing `window.__APP_CONFIG__` is not an error.

## Transform rules

- **`get` with `defaultValue`:** returns `defaultValue` for an unset value without calling `transform`. For a set value, returns `defaultValue` if `transform` returns `undefined` or `null`.
- **`get` without `defaultValue`:** passes `undefined` to `transform` when unset.
- **`getRequired`:** accepts no `defaultValue`, passes a `string` to `transform`, and throws if `transform` returns `undefined` or `null`.

```typescript
import { RuntimeConfig } from '@venizia/ardor';

export const apiPort: number = RuntimeConfig.getRequired({
  key: 'VITE_API_PORT',
  transform: (raw) => {
    const port = Number(raw);

    return Number.isInteger(port) ? port : undefined;
  },
});
```

## Errors

Thrown errors are `ApplicationError` instances from `@venizia/ignis-inversion`. Messages name the key and never the value; the key is also in `extra.key`. Match by `error.normalized.code`, not message text:

| Constant | Value | When thrown |
| --- | --- | --- |
| `RUNTIME_CONFIG_REQUIRED_CODE` | `'ardor.runtime_config.required'` | `getRequired` finds an unset key |
| `RUNTIME_CONFIG_INVALID_CODE` | `'ardor.runtime_config.invalid'` | `transform` throws (either method) or returns `undefined`/`null` in `getRequired` |

The global property name read from `globalThis` is exported as `RUNTIME_CONFIG_GLOBAL` (`'__APP_CONFIG__'`).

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
