---
title: Add a Language and Custom Messages
description: Configure custom message bundles, add a second language, type translation keys, and synchronize the active locale with backend requests in ARDOR.
---

# Add a Language and Custom Messages

To add custom messages and support multiple languages in ARDOR, bind `CoreBindings.I18N_PROVIDER_OPTIONS` in an application configuration class. `BaseArdorApplication` binds `DefaultI18nProvider` itself and reads those options, so there is no provider to write.

```ts
// src/configurations/i18n.configuration.ts
import {
  configuration,
  CoreBindings,
  type II18nProviderOptions,
  provide,
  vietnameseMessages,
} from '@venizia/ardor';

export const messagesEnglish = {
  app: {
    title: 'Acme Admin',
    welcome: 'Welcome back',
    products: { title: 'Products', empty: 'No products found' },
  },
};

export const messagesVietnamese = {
  ...vietnameseMessages,
  app: {
    title: 'Quản trị Acme',
    welcome: 'Chào mừng trở lại',
    products: { title: 'Sản phẩm', empty: 'Không tìm thấy sản phẩm nào' },
  },
};

@configuration()
export class I18nConfiguration {
  @provide({ key: CoreBindings.I18N_PROVIDER_OPTIONS })
  i18nProviderOptions(): II18nProviderOptions {
    return {
      i18nSources: { en: messagesEnglish, vi: messagesVietnamese },
      languages: [
        { locale: 'en', name: 'English' },
        { locale: 'vi', name: 'Tiếng Việt' },
      ],
    };
  }
}
```

`@configuration()` marks the class. An app from the preset registers it, because `src/application.ts` returns `AutoArtifacts` from `artifacts()` (see [Auto boot](../core-concepts/auto-boot)).

## 1. Configure message bundles and provider options

`DefaultI18nProvider` wraps `polyglotI18nProvider` from `ra-i18n-polyglot`. It resolves `II18nProviderOptions`, bound under `CoreBindings.I18N_PROVIDER_OPTIONS`. The options are `i18nSources` (locale codes mapped to messages, or to lazy loaders), `languages` (the locales on offer and their labels) and `fallback`. Each option, its default and the order of the message layers are in [Internationalization](../../references/i18n#options).

A catalog lists only what it adds or changes: `ra.*` and a feature's English texts show wherever a catalog has no text. Do not spread `englishMessages` into it. Spread `vietnameseMessages` to take ARDOR's Vietnamese texts for `ra.*`, and group your own translations under a namespace such as `app`.

## 2. Type custom keys with module augmentation

By default, `TUseTranslateKeys` accepts only `TUseTranslateKeysDefault`, computed as `TFullPaths<typeof englishMessages>`. Custom keys such as `'app.title'` cause a TypeScript error unless registered, so do this step before you call `translate` with them.

Augment `IUseTranslateKeysOverrides` on `@venizia/ardor` using the kernel utility type `TFullPaths`. List only the keys you add: the default keys stay valid.

The type needs the shape of the English messages of step 1. The snippet below repeats it as `appMessages` so that it compiles on its own; in your project, import `messagesEnglish` instead.

```ts
// src/translate-keys.ts
import type { TFullPaths } from '@venizia/ardor';

const appMessages = {
  app: {
    title: 'Acme Admin',
    welcome: 'Welcome back',
    products: { title: 'Products', empty: 'No products found' },
  },
};

type TAppMessageKeys = TFullPaths<typeof appMessages>;

declare module '@venizia/ardor' {
  interface IUseTranslateKeysOverrides extends Record<TAppMessageKeys, true> {}
}
```

Always augment `@venizia/ardor` rather than internal packages directly. For details, see [Module augmentation](../../best-practices/module-augmentation).

## 3. Translate messages in UI components

Call the `useTranslate` hook from the `Ardor` namespace of `@venizia/ardor` (the same function as `useTranslate`) to read messages inside React components:

```tsx
import { Ardor } from '@venizia/ardor';

export const DashboardHeader = () => {
  const translate = Ardor.useTranslate();

  return (
    <div>
      <h1>{translate('app.title')}</h1>
      <p>{translate('app.welcome')}</p>
      <span>{translate('ra.action.save')}</span>
    </div>
  );
};
```

`Ardor.useTranslate()` already returns `TUseTranslateFn`, so a key is checked at compile time without an annotation: the keys under `app.*` compile because step 2 registered them. With no i18n provider mounted, ra-core's default provider is used.

## 4. Language switcher and initial locale

The provider starts in the locale the user chose last time, else the browser's language when `languages` offers it, else the first entry of `languages`. The rules are in [Initial locale](../../references/i18n#initial-locale), and the stored choice, its key and how to turn it off are in [The chosen locale is kept](../../references/i18n#the-chosen-locale-is-kept).

Use `useLocaleState` and `useLocales` from `ra-core` to render a language switcher:

```tsx
import { useLocales, useLocaleState } from 'ra-core';
import type { ChangeEvent } from 'react';

export const LanguageSwitcher = () => {
  const [currentLocale, setLocale] = useLocaleState();
  const locales = useLocales();

  const handleLocaleChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setLocale(event.target.value);
  };

  return (
    <label>
      <span>Language: </span>
      <select value={currentLocale} onChange={handleLocaleChange} aria-label="Select language">
        {locales.map((item) => {
          return (
            <option key={item.locale} value={item.locale}>
              {item.name}
            </option>
          );
        })}
      </select>
    </label>
  );
};
```

## 5. Synchronize locale with network requests and browser document

Three hooks keep the rest of the page in step with the locale: `useRequestHeaderLocale`, `useHtmlLang` and `useDocumentTitle`. Their options are in [Admin hooks](../../references/hooks/admin). Put the first two in a root layout component and `useDocumentTitle` in screens, and pass the layout to the `layout` prop of `ArdorApplication` (see [Application](../core-concepts/application)):

```tsx
// src/layout.tsx
import { Ardor } from '@venizia/ardor';
import type { CoreLayoutProps } from 'ra-core';

export const AdminLayout = ({ children }: CoreLayoutProps) => {
  Ardor.useHtmlLang();
  Ardor.useRequestHeaderLocale();

  return <div className="admin-container">{children}</div>;
};

export const ProductsPage = () => {
  const translate = Ardor.useTranslate();

  Ardor.useDocumentTitle({
    title: translate('app.products.title'),
    appTitle: translate('app.title'),
    separator: ' - ',
  });

  return (
    <div>
      <h2>{translate('app.products.title')}</h2>
      <p>{translate('app.products.empty')}</p>
    </div>
  );
};
```

## Related

- [Configuration](../core-concepts/configuration): Application configuration and provider bindings
- [Internationalization reference](../../references/i18n): `DefaultI18nProvider` options and locale resolution
- [Module augmentation](../../best-practices/module-augmentation): TypeScript interface augmentation patterns
- [Hooks reference](../../references/hooks): Complete reference of ARDOR React hooks
