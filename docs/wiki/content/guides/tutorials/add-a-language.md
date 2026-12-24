---
title: Add a Language and Custom Messages
description: Configure custom message bundles, add a second language, type translation keys, and synchronize the active locale with backend requests in ARDOR.
---

# Add a Language and Custom Messages

Bind `CoreBindings.I18N_PROVIDER_OPTIONS` in a `@configuration()` class. `BaseArdorApplication` binds `DefaultI18nProvider` automatically and reads those options.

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
    title: 'Shop Admin',
    welcome: 'Welcome back',
    products: { title: 'Products', empty: 'No products found' },
  },
};

export const messagesVietnamese = {
  ...vietnameseMessages,
  app: {
    title: 'Quản trị cửa hàng',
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

## 1. Configure message bundles

`DefaultI18nProvider` accepts `i18nSources` (message objects or lazy loaders), `languages`, `fallback` (default `{ locale: 'en' }`), and `locale.persist`. See [Internationalization](../../references/i18n#options) for defaults and layer order.

List only keys you add or override. Do not spread `englishMessages`: `ra.*` and feature English texts fall through automatically. Spread `vietnameseMessages` to keep ARDOR's Vietnamese `ra.*` texts.

## 2. Type custom keys

`TUseTranslateKeys` only allows built-in `englishMessages` paths by default. Augment `IUseTranslateKeysOverrides` on `@venizia/ardor` (not internal packages):

```ts
// src/translate-keys.ts
import type { TFullPaths } from '@venizia/ardor';

const appMessages = {
  app: {
    title: 'Shop Admin',
    welcome: 'Welcome back',
    products: { title: 'Products', empty: 'No products found' },
  },
};

type TAppMessageKeys = TFullPaths<typeof appMessages>;

declare module '@venizia/ardor' {
  interface IUseTranslateKeysOverrides extends Record<TAppMessageKeys, true> {}
}
```

In your app, import `messagesEnglish` from step 1 instead of repeating it. See [Module augmentation](../../best-practices/module-augmentation).

## 3. Translate messages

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

`Ardor.useTranslate()` checks keys at compile time using the augmentation from step 2.

## 4. Language switcher

The provider picks the last stored locale, else a matching browser language from `languages`, else the first entry in `languages` ([Initial locale](../../references/i18n#initial-locale), [The chosen locale is kept](../../references/i18n#the-chosen-locale-is-kept)).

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

## 5. Sync locale with requests and document

Mount `useHtmlLang` and `useRequestHeaderLocale` in your root layout (passed to `ArdorApplication`'s `layout` prop), and `useDocumentTitle` per page ([Admin hooks](../../references/hooks/admin)):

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

- [Internationalization](../../references/i18n)
- [Module augmentation](../../best-practices/module-augmentation)
- [Admin hooks](../../references/hooks/admin)
