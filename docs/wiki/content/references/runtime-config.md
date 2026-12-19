---
title: Runtime config
description: RuntimeConfig.get and getRequired read a value that a deployment changes without a rebuild.
---

# Runtime config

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
