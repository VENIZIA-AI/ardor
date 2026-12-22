<h1 align="center">
  <a href="https://ardor.venizia.ai/extensions/foreign-applications/">
    <img src="../../docs/wiki/content/public/readme/example-foreign-next-app.webp" alt="Foreign Next.js app - A Next.js app in a frame, its routes kept in step with the shell." width="100%">
  </a>
</h1>

A standalone Next.js app (App Router, Next 16) shown by the foreign host in an iframe, as the remote `console`. Module
Federation does not fit Next's App Router (the Module Federation docs for Next.js say "App Router Not Supported"), so
a Next app joins the host the other way: as a framed page. It uses `@venizia/ardor/remote`, which has no React in it.

## Run it

```bash
bun install && make build    # once, from the repository root
cd examples/foreign-next-app
bun run server:dev           # next dev on :5178
bun run compile              # next build, then
bun run start                # next start on :5178
```

Start the host (see the host's README) and press "Show the Next frame". The browser test (`make e2e-frame`, one engine at
a time: `E2E_ENGINE=chrome|chromium|msedge|firefox|webkit`) builds and starts this app, the other framed apps and the
host itself.

## What it shows

| File | What it shows |
| --- | --- |
| `app/frame-shell.tsx` | A client component: `ForeignFrame.connect`, a `COUNT_ITEMS` answer, and `ForeignFrame.syncRoute` in the same task as the channel |
| `app/frame-router.ts` | The adapter: the App Router has no `subscribe`, so the page feeds it `usePathname` and the `push` of `useRouter` |
| `app/frame-history.ts` | Inside a frame `pushState` replaces the current entry: Next has no memory router, and its own entries would be steps of the host's Back button |
| `app/page.tsx`, `app/orders/page.tsx`, `app/about/page.tsx` | The three pages |
| `next.config.mjs` | `transpilePackages: ['foreign-host']`: the host's contract is TypeScript source |

`bun check` checks the files of `app/`; `next build` runs its own type check too.

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>ARDOR is built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
