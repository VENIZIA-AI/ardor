---
title: Hooks
description: Every React hook ARDOR exports, grouped by what it reaches (the container, Redux, the admin, and the browser).
---

# Hooks

ARDOR hooks reach the application container, Redux state, ra-core, and the browser. Import them from `@venizia/ardor` through the `Ardor` namespace, or as bare named exports from `@venizia/ardor` (`@venizia/ardor-react` and `@venizia/ardor-admin` export their own subsets).

## One name for every hook: `Ardor`

`Ardor` holds every hook listed below except `DispatchHook.create`, `SelectorHook.create`, and `ErrorText.resolve`. `Ardor.useRepository(...)` is the same function as `useRepository(...)`, and the React Rules of Hooks check both identically.

```tsx
import { Ardor, service } from '@venizia/ardor';

@service()
export class PricingService {
  total(opts: { quantity: number }): number {
    return opts.quantity * 3;
  }
}

export const Total = () => {
  const pricing = Ardor.useService({ target: PricingService });
  Ardor.useDocumentTitle({ title: 'Total', appTitle: 'Back Office' });

  return <span>{pricing.total({ quantity: 2 })}</span>;
};
```

A bundler keeps only the hooks you call through `Ardor`. Do not index it with a computed key (`Ardor[name]`), or the bundler keeps all of them.

## Container

<span id="which-hook-do-i-need"></span><span id="reach-the-container"></span>

Details: [Container and Redux hooks](./hooks/container).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="useapplicationcontext"></span>[`useApplicationContext`](./hooks/container#reach-the-container) | Read the container from `ApplicationContext` | `Container` |
| <span id="useapplicationcontainer"></span>[`useApplicationContainer`](./hooks/container#reach-the-container) | Read `opts.container` or the context container | `Container` |
| <span id="useapplicationlogger"></span>[`useApplicationLogger`](./hooks/container#reach-the-container) | Read the application logger | `ILogger` |
| <span id="useinjectable"></span>[`useInjectable`](./hooks/container#resolve-a-binding-useinjectable) | Resolve by class, or by key when there is no class | Bound instance |
| <span id="useservice"></span>[`useService`](./hooks/container#resolve-by-namespace) | Resolve a class in `services` | Instance |
| <span id="userepository"></span>[`useRepository`](./hooks/container#resolve-by-namespace) | Resolve a class in `repositories` | Instance |
| <span id="useprovider"></span>[`useProvider`](./hooks/container#resolve-by-namespace) | Resolve a class in `providers`, or a `CoreBindings` key | Instance |
| <span id="usecomponent"></span>[`useComponent`](./hooks/container#resolve-by-namespace) | Resolve a class in `components` | Instance |
| <span id="useconfiguration"></span>[`useConfiguration`](./hooks/container#resolve-by-namespace) | Resolve a class in `configurations` | Instance |

## Redux

Details: [Container and Redux hooks](./hooks/container#redux).

| Factory | Use it to | Returns |
| --- | --- | --- |
| <span id="dispatchhook-create"></span>[`DispatchHook.create`](./hooks/container#dispatchhook-create) | Build typed dispatch hooks for a store | `{ useAppDispatch, useMultipleAppDispatch }` |
| <span id="selectorhook-create"></span>[`SelectorHook.create`](./hooks/container#selectorhook-create) | Build typed selector hooks for state | `{ useAppSelector, useShallowEqualSelector, useDeepEqualSelector }` |

## Admin

<span id="ra-core-companions"></span>

Details: [Admin hooks](./hooks/admin).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="usetranslate"></span>[`useTranslate`](./hooks/admin#translate) | Translate a typed message key | Translate function |
| <span id="useuntypedtranslate"></span>[`useUntypedTranslate`](./hooks/admin#translate) | Translate a runtime key | Translate function |
| <span id="usenotifyerror"></span>[`useNotifyError`](./hooks/admin#notify-an-error-usenotifyerror) | Show an `ApplicationError` notification | Notification callback |
| <span id="errortext-resolve"></span>[`ErrorText.resolve`](./hooks/admin#errortext-resolve) | Choose error text without React | `TErrorText` |
| <span id="userefreshtoken"></span>[`useRefreshToken`](./hooks/admin#userefreshtoken) | Refresh the session token | `() => Promise<boolean>` |
| <span id="useroles"></span>[`useRoles`](./hooks/admin#useroles) | Read the signed-in user's roles | `ReadonlySet<string>` |
| <span id="usefeatures"></span>[`useFeatures`](./hooks/admin#usefeatures) | List mounted features | `Array<TFeature>` |
| <span id="usemenuentries"></span>[`useMenuEntries`](./hooks/admin#usemenuentries) | List permitted menu entries | `Array<TFeatureMenuEntry>` |
| <span id="usedocumenttitle"></span>[`useDocumentTitle`](./hooks/admin#usedocumenttitle) | Set the tab title (with layout fallback) | `void` |
| <span id="usehtmllang"></span>[`useHtmlLang`](./hooks/admin#usehtmllang) | Keep `<html lang>` on the active locale | `void` |
| <span id="userequestheaderlocale"></span>[`useRequestHeaderLocale`](./hooks/admin#userequestheaderlocale) | Send the active locale on REST requests | `void` |

## Browser and UI

<span id="browser-and-ui-utilities"></span>

Details: [Editing and UI hooks](./hooks/editing), [Element size, viewport and network hooks](./hooks/browser), and [`useStoredState`](./hooks/stored-state).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="usedebounce"></span>[`useDebounce`](./hooks/editing#usedebounce) | Debounce a changing value | `{ debouncedValue }` |
| <span id="useautosave"></span>[`useAutosave`](./hooks/editing#useautosave) | Autosave after changes stop | `void` |
| <span id="useconfirm"></span>[`useConfirm`](./hooks/editing#useconfirm) | Promise-based confirmation state | Confirmation controls |
| <span id="usecopytoclipboard"></span>[`useCopyToClipboard`](./hooks/editing#usecopytoclipboard) | Copy text to the clipboard | `{ copy, isCopied }` |
| <span id="usebeforeunload"></span>[`useBeforeUnload`](./hooks/editing#usebeforeunload) | Prompt before leaving the page | `void` |
| <span id="useelementsize"></span>[`useElementSize`](./hooks/browser#useelementsize) | Measure an element | `{ width, height, measured }` |
| <span id="useresizeeffect"></span>[`useResizeEffect`](./hooks/browser#useresizeeffect) | Run a callback on resize | `void` |
| <span id="useintersection"></span>[`useIntersection`](./hooks/browser#useintersection) | Track whether an element is in view | Entry, or one per target |
| <span id="usestoredstate"></span>[`useStoredState`](./hooks/stored-state) | Sync a value in local or session storage | `{ value, setValue, remove }` |
| <span id="usewindowdimensions"></span>[`useWindowDimensions`](./hooks/browser#usewindowdimensions) | Track `window.innerWidth` and `innerHeight` | `{ width, height }` |
| <span id="usemediaquery"></span>[`useMediaQuery`](./hooks/browser#usemediaquery) | Match a CSS media query | `boolean` |
| <span id="usebreakpoint"></span>[`useBreakpoint`](./hooks/browser#usebreakpoint) | Track the active breakpoint | `{ name, isAtLeast, isBelow }` |
| <span id="usedocumentvisibility"></span>[`useDocumentVisibility`](./hooks/browser#usedocumentvisibility) | Track whether the tab is visible | `'visible' \| 'hidden'` |
| <span id="useonlinestatus"></span>[`useOnlineStatus`](./hooks/browser#useonlinestatus) | Track whether the browser is online | `boolean` |

## Related

- [Application](./application)
- [Binding keys](./binding-keys)
- [Data provider](./data-provider)
