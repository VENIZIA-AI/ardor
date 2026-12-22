<h1 align="center">
  <a href="https://ardor.venizia.ai/extensions/foreign-applications/">
    <img src="../../docs/wiki/content/public/readme/example-foreign-svelte-remote.webp" alt="Foreign Svelte remote - A Svelte 5 app inside an ARDOR shell, with no bridge package." width="100%">
  </a>
</h1>

A remote written in Svelte 5 and loaded over Module Federation. It uses no React and no bridge: the entry is
`@venizia/ardor/remote`, which has no React in it. The host loads it as the remote `tally`.

## Run it

```bash
bun install && make build    # once, from the repository root
cd examples/foreign-svelte-remote
bun run server:dev           # Vite dev on :5176
bun run compile              # or build dist/, then
bun run preview              # serve it on :5176
bun run test                 # builds the remote and checks the manifest and the scoped CSS
```

Start the React remote on :5174 too, then the host (see the host's README), and press "Show the Svelte remote". The
browser test of the pair (`make e2e-svelte`, one engine at a time: `E2E_ENGINE=chrome|chromium|msedge|firefox|webkit`)
starts all three servers itself.

## What it shows

| File | What it shows |
| --- | --- |
| `.configs/builders/vite.config.ts` | `foreignScope`, `@sveltejs/vite-plugin-svelte` and `federation` with `manifest: true` and `cssInjection: 'manual'`; an absolute `base` so chunks load from this origin |
| `src/expose.ts` | `ForeignApplication.from` with `create` returning the application |
| `src/application.ts` | `AbstractForeignApplication`: `doMount` serves `COUNT_ITEMS` with `ipc.bind` with the contract entry and calls `mount(Tally, { target, props })`, `doUnmount` calls `unmount` |
| `src/tally.svelte` | `ipc.invoke` of `GET_AUTH_TOKEN`, `ipc.listen` to `THEME_CHANGED` (removed in `onDestroy`), and the component's CSS, with a `:root` rule the plugin rewrites to `:scope`; Svelte adds its own class to each selector, inside the scope |
| `src/env.d.ts` | The `*.svelte` module type. `bun check` does not look inside a `.svelte` file: its script is not type-checked here |
| `src/__tests__/build.test.ts` | The real build: the manifest and every CSS rule inside `@scope` |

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
