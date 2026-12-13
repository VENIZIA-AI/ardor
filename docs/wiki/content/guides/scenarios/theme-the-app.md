---
title: Theme the preset app
description: Change the colours of an app from the VULCAN preset and add a light and dark switch.
---

# Theme the preset app

**Goal:** change the colours and add a light and dark switch.

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)). It uses Tailwind CSS v4, with no `tailwind.config` file.

## Steps

### 1. Change the colours

Every token is a CSS variable in `src/themes/index.css`, such as `--primary`, `--background` and `--radius`. Components read the tokens, so editing them restyles the app.

### 2. Let the app choose the theme

The preset follows the system's light or dark preference. For a switch, change the `@custom-variant` line and turn the `@media` block into a selector in the same file:

```css
@custom-variant dark (&:where([data-theme='dark'], [data-theme='dark'] *));

:root {
  color-scheme: light;
  /* ...the light tokens, unchanged */
}

:root[data-theme='dark'] {
  color-scheme: dark;
  /* ...the dark tokens that were inside @media (prefers-color-scheme: dark) */
}
```

### 3. Add the button

Create `src/components/theme-toggle.tsx`. `useStoredState` keeps the choice in the browser. Render the button on every page, such as in your layout: it applies the theme when it mounts.

```tsx
import { Ardor } from '@venizia/ardor';
import { useEffect } from 'react';

export const ThemeToggle = () => {
  const { value, setValue } = Ardor.useStoredState({
    key: '@app/prefs/theme',
    defaultValue: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  });

  useEffect(() => {
    document.documentElement.dataset.theme = value;
  }, [value]);

  return (
    <button type="button" onClick={() => setValue(value === 'dark' ? 'light' : 'dark')}>
      {value === 'dark' ? 'Light theme' : 'Dark theme'}
    </button>
  );
};
```

## What you should see

- The button switches the colours.
- A reload keeps your choice.
- With no choice yet, the app starts from the system preference.

## Common errors

| What you see | Cause and fix |
| --- | --- |
| The page flashes light before dark on load | The theme is applied after React mounts |
| The button works but the colours do not change | The dark tokens are still inside the `@media` block |

## Related

- [Create a Project](../get-started/create-a-project)
- [useStoredState](../../references/hooks#usestoredstate)
