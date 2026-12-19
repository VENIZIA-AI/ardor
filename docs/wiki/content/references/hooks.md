---
title: Hooks
description: Every React hook ARDOR exports, grouped by what it reaches (the container, Redux, the admin, and the browser).
---

# Hooks

ARDOR hooks reach the application container, Redux state, ra-core and the browser. All of them are exported from `@venizia/ardor`.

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

  return <span>{pricing.total({ quantity: 2 })}</span>;
};
```

## One name for every hook: `Ardor`

`Ardor` is a namespace that holds every hook on these pages except the Redux factories and `ErrorText.resolve`, the way `React.useState` holds a React hook. `Ardor.useRepository(...)` is the same function as `useRepository(...)`, and the Rules of Hooks check a call through `Ardor` like any other hook call. `@venizia/ardor-react` and `@venizia/ardor-admin` export their own subsets if you install only one package. Bare named imports (`import { useX } from '@venizia/ardor'`) refer to the same functions and produce the same bundle.

```tsx
import { Ardor } from '@venizia/ardor';

export const StatusTitle = () => {
  Ardor.useDocumentTitle({ title: 'Status', appTitle: 'Back Office' });

  return <span>Ready</span>;
};
```

It adds no bytes: a bundler keeps only the hooks you call through `Ardor`. Do not index it with a computed key (`Ardor[name]`), which makes the bundler keep all of them.

## Container

<span id="which-hook-do-i-need"></span><span id="reach-the-container"></span>

Resolve services, repositories, providers, components and configurations from the application container. Details: [Container and Redux hooks](./hooks/container).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="useapplicationcontext"></span>[`useApplicationContext`](./hooks/container#reach-the-container) | Read the container from `ApplicationContext` | `Container` |
| <span id="useapplicationcontainer"></span>[`useApplicationContainer`](./hooks/container#reach-the-container) | Read the container from `opts.container` or the context | `Container` |
| <span id="useapplicationlogger"></span>[`useApplicationLogger`](./hooks/container#reach-the-container) | Read the application logger | `ILogger` |
| <span id="useinjectable"></span>[`useInjectable`](./hooks/container#resolve-a-binding-useinjectable) | Resolve a binding by class, or by key when it has no class | The bound instance |
| <span id="useservice"></span>[`useService`](./hooks/container#resolve-by-namespace) | Resolve a class in the `services` namespace | The instance |
| <span id="userepository"></span>[`useRepository`](./hooks/container#resolve-by-namespace) | Resolve a class in the `repositories` namespace | The instance |
| <span id="useprovider"></span>[`useProvider`](./hooks/container#resolve-by-namespace) | Resolve a class in the `providers` namespace, or a `CoreBindings` provider by key | The instance |
| <span id="usecomponent"></span>[`useComponent`](./hooks/container#resolve-by-namespace) | Resolve a class in the `components` namespace | The instance |
| <span id="useconfiguration"></span>[`useConfiguration`](./hooks/container#resolve-by-namespace) | Resolve a class in the `configurations` namespace | The instance |

## Redux

Typed hooks for a store. Details: [Container and Redux hooks](./hooks/container#redux).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="dispatchhook-create"></span>[`DispatchHook.create`](./hooks/container#dispatchhook-create) | Build typed dispatch hooks for a store | `{ useAppDispatch, useMultipleAppDispatch }` |
| <span id="selectorhook-create"></span>[`SelectorHook.create`](./hooks/container#selectorhook-create) | Build typed selector hooks for the state | `{ useAppSelector, useShallowEqualSelector, useDeepEqualSelector }` |

## Admin

<span id="ra-core-companions"></span>

Translation, errors, the session, features, menus and the page head. Details: [Admin hooks](./hooks/admin).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="usetranslate"></span>[`useTranslate`](./hooks/admin#translate) | Translate a typed message key | Translate function |
| <span id="useuntypedtranslate"></span>[`useUntypedTranslate`](./hooks/admin#translate) | Translate a key known only at runtime | Translate function |
| <span id="usenotifyerror"></span>[`useNotifyError`](./hooks/admin#notify-an-error-usenotifyerror) | Show an `ApplicationError` as a notification | Notification callback |
| <span id="errortext-resolve"></span>[`ErrorText.resolve`](./hooks/admin#errortext-resolve) | Choose the text an error shows, without React | `TErrorText` |
| <span id="userefreshtoken"></span>[`useRefreshToken`](./hooks/admin#userefreshtoken) | Refresh the session token | `() => Promise<boolean>` |
| <span id="useroles"></span>[`useRoles`](./hooks/admin#useroles) | Read the roles of the signed-in user | `ReadonlySet<string>` |
| <span id="usefeatures"></span>[`useFeatures`](./hooks/admin#usefeatures) | List the mounted features | `Array<TFeature>` |
| <span id="usemenuentries"></span>[`useMenuEntries`](./hooks/admin#usemenuentries) | List the menu entries the user may open | `Array<TFeatureMenuEntry>` |
| <span id="usedocumenttitle"></span>[`useDocumentTitle`](./hooks/admin#usedocumenttitle) | Set the tab title, with a fallback for layouts | `void` |
| <span id="usehtmllang"></span>[`useHtmlLang`](./hooks/admin#usehtmllang) | Keep `<html lang>` equal to the locale | `void` |
| <span id="userequestheaderlocale"></span>[`useRequestHeaderLocale`](./hooks/admin#userequestheaderlocale) | Send the locale with each data provider request | `void` |

## Browser and UI

<span id="browser-and-ui-utilities"></span>

Editing helpers, element size and visibility, stored state, the viewport and the network. Details: [Editing and UI hooks](./hooks/editing), [Element size, viewport and network hooks](./hooks/browser) and [`useStoredState`](./hooks/stored-state).

| Hook | Use it to | Returns |
| --- | --- | --- |
| <span id="usedebounce"></span>[`useDebounce`](./hooks/editing#usedebounce) | Debounce a changing value | `{ debouncedValue }` |
| <span id="useautosave"></span>[`useAutosave`](./hooks/editing#useautosave) | Autosave data after it stops changing | `void` |
| <span id="useconfirm"></span>[`useConfirm`](./hooks/editing#useconfirm) | Show a Promise-based confirmation | Confirmation controls |
| <span id="usecopytoclipboard"></span>[`useCopyToClipboard`](./hooks/editing#usecopytoclipboard) | Copy text to the clipboard | `{ copy, isCopied }` |
| <span id="usebeforeunload"></span>[`useBeforeUnload`](./hooks/editing#usebeforeunload) | Prompt before the user leaves the page | `void` |
| <span id="useelementsize"></span>[`useElementSize`](./hooks/browser#useelementsize) | Measure an element | `{ width, height, measured }` |
| <span id="useresizeeffect"></span>[`useResizeEffect`](./hooks/browser#useresizeeffect) | Run a callback when elements resize | `void` |
| <span id="useintersection"></span>[`useIntersection`](./hooks/browser#useintersection) | Check whether an element is in view | An entry, or one per target |
| <span id="usestoredstate"></span>[`useStoredState`](./hooks/stored-state) | Keep a value in local or session storage | `{ value, setValue, remove }` |
| <span id="usewindowdimensions"></span>[`useWindowDimensions`](./hooks/browser#usewindowdimensions) | Track the inner size of the window | `{ width, height }` |
| <span id="usemediaquery"></span>[`useMediaQuery`](./hooks/browser#usemediaquery) | Check whether a media query matches | `boolean` |
| <span id="usebreakpoint"></span>[`useBreakpoint`](./hooks/browser#usebreakpoint) | Track the current breakpoint | `{ name, isAtLeast, isBelow }` |
| <span id="usedocumentvisibility"></span>[`useDocumentVisibility`](./hooks/browser#usedocumentvisibility) | Track whether the tab is visible | `'visible' \| 'hidden'` |
| <span id="useonlinestatus"></span>[`useOnlineStatus`](./hooks/browser#useonlinestatus) | Track whether the browser is online | `boolean` |

## Related

- [Application](./application)
- [Binding keys](./binding-keys)
- [Data provider](./data-provider)
- [Module augmentation](../best-practices/module-augmentation)
