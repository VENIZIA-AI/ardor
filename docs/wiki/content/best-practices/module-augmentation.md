---
title: Typing your keys
description: Type hand-bound values with BindingKey.build, augment @venizia/ardor for translation keys, and verify the augmentation with the compiler.
---

# Typing your keys

Classes resolve by `{ target }` through their namespace hook (`Ardor.useService({ target: PricingService })`) and infer their type automatically. Two things need explicit typing: values bound by hand under your own keys, and the keys `useTranslate` accepts.

## Type a value bound by hand

Create each key once as a `static readonly` member with `BindingKey.build<T>` so `useInjectable({ key })` returns `T` with no generic. `TBindingKey` and `TBindingKeyValue` are imported from `@venizia/ignis-inversion` (not re-exported by `@venizia/ardor`).

```tsx
import { Ardor, BindingKey, configuration, provide } from '@venizia/ardor';

export class AppBindings {
  static readonly SOCKET_URL = BindingKey.build<string>({ key: '@app/socket/url' });
}

@configuration()
export class SocketConfiguration {
  @provide({ key: AppBindings.SOCKET_URL })
  socketURL(): string {
    return 'wss://example.com/socket';
  }
}

export const SocketAddress = () => {
  const url = Ardor.useInjectable({ key: AppBindings.SOCKET_URL });

  return <code>{url}</code>;
};
```

`@inject({ key })` is not checked against the parameter it decorates: annotate the parameter with `TBindingKeyValue<typeof AppBindings.SOCKET_URL>`. `Ardor.useInjectable({ key })` throws if nothing is bound under the key; bind it in a listed configuration or in `bindContext()`.

> [!WARNING]
> Do not derive keys from `bindingList()`. It binds classes, which resolve by `{ target }`.

Plain strings do not compile as keys. Do not use `build<unknown>` when the value has a known type, and do not create keys for classes.

## Augment translation keys on the umbrella package

`TUseTranslateKeys` is `TFullPaths<typeof englishMessages> | keyof IUseTranslateKeysOverrides`. Only the keys of `IUseTranslateKeysOverrides` matter; property values are ignored, so the convention is `true`.

Always augment `@venizia/ardor`, not `@venizia/ardor-admin`. TypeScript follows `export *` to merge into the real interface. Augmenting `@venizia/ardor-admin` without listing it in `package.json` fails with `TS2664` under non-hoisting linkers (Bun `isolated`, pnpm), even though it compiles under hoisted linkers.

Keep all augmentations in one module file: either `src/application.ts` or `src/types/augmentation.d.ts` (covered by `tsconfig.json` `include`). A file with no top-level `import` or `export` is a script, so `declare module` creates an ambient module instead of augmenting the real one. Include an `import type` or `export {};`.

```ts
import type { TFullPaths } from '@venizia/ardor';

const messages = { app: { products: { title: 'Products' } } };

declare module '@venizia/ardor' {
  interface IUseTranslateKeysOverrides extends Record<TFullPaths<typeof messages>, true> {}
}

export {};
```

Keep `messages` typed from its literal shape (plain literal or `as const`); `Record<string, unknown>` produces no literal paths. Do not list keys by hand or cast a key string to `TUseTranslateKeys` to silence typos.

## Verify with a compile error

An augmentation that silently does nothing looks identical to a working one until a typo ships. Verify it with `// @ts-expect-error` in a file `tsc` compiles; if the directive errors as unused, the augmentation is not picked up.

```tsx
import { Ardor, BindingKey, type TUseTranslateFn } from '@venizia/ardor';

class ClockKeys {
  static readonly NOW = BindingKey.build<() => number>({ key: '@app/clock/now' });
}

declare module '@venizia/ardor' {
  // Minimal literal entry for this standalone check.
  interface IUseTranslateKeysOverrides {
    'app.products.title': true;
  }
}

export const VerifyKeys = () => {
  const now: () => number = Ardor.useInjectable({ key: ClockKeys.NOW });

  // @ts-expect-error - a plain string is not a binding key
  Ardor.useInjectable({ key: '@app/clock/missing' });

  const translate: TUseTranslateFn = Ardor.useTranslate();
  const title = translate('app.products.title');

  // @ts-expect-error - 'app.products.missing' is not a declared translation key
  translate('app.products.missing');

  return <h1 title={String(now())}>{title}</h1>;
};
```

Do not rely on editor hover tooltips: editors can read a `.d.ts` file that `tsc` excludes.

## Common pitfalls

- **Passing a generic on a typed key.** `useInjectable<Other>({ key })` compiles only when `Other` matches the key's type; omit the generic. A variable holding either `{ target }` or `{ key }` returns `unknown` and rejects any generic: narrow it after the call.
- **Runtime-built translation keys.** A plain `string` is not a `TUseTranslateKeys`; type the value at its source (such as a label map) or narrow it first.

## Related

- [Binding keys](../references/binding-keys)
- [i18n reference](../references/i18n)
- [Hooks reference](../references/hooks)
