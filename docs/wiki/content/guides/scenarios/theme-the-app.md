---
title: Theme the preset app
description: Change the colors of an app from the VULCAN preset and add a light and dark switch.
---

# Theme the preset app

An app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) uses Tailwind CSS v4 with no `tailwind.config` file.

## 1. Edit tokens

Edit the CSS variables in `src/themes/index.css` (such as `--primary`, `--background`, and `--radius`). Components read them directly.

## 2. Switch dark mode by attribute

The preset follows the system preference by default. To control it with a button, update `@custom-variant` and move the dark tokens out of `@media (prefers-color-scheme: dark)` in `src/themes/index.css`:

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

## 3. Add the toggle

Create `src/components/theme-toggle.tsx` and render it in your layout so it applies the theme on mount. Storing under `@app/prefs/` keeps the choice across sign-outs.

```tsx
import { Ardor } from '@venizia/ardor';
import { useEffect } from 'react';

export const ThemeToggle = () => {
  const isDark = Ardor.useMediaQuery({ query: '(prefers-color-scheme: dark)' });
  const { value, setValue } = Ardor.useStoredState({
    key: '@app/prefs/theme',
    defaultValue: isDark ? 'dark' : 'light',
  });

  useEffect(() => {
    document.documentElement.dataset.theme = value;
  }, [value]);

  return (
    <button
      type="button"
      onClick={() => {
        return setValue(value === 'dark' ? 'light' : 'dark');
      }}
    >
      {value === 'dark' ? 'Light theme' : 'Dark theme'}
    </button>
  );
};
```

## Common errors

| What you see | Cause and fix |
| --- | --- |
| The button works but colors stay the same | Dark tokens are still inside `@media`. Move them to `:root[data-theme='dark']`. |

## Related

- [Create a Project](../get-started/create-a-project)
- [useStoredState](../../references/hooks#usestoredstate)
