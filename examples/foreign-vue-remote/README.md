<h1 align="center">
  <a href="https://ardor.venizia.ai/extensions/foreign-applications/">
    <img src="../../docs/wiki/content/public/readme/example-foreign-vue-remote.webp" alt="Foreign Vue remote - A Vue 3 app inside an ARDOR shell, with no bridge package." width="100%">
  </a>
</h1>

A remote written in Vue 3 and loaded by [foreign-host](../foreign-host/) over Module Federation, with no bridge
package. `ForeignApplication.from` takes an application whose `doMount` and `doUnmount` are the two Vue calls
(`createApp(...).mount(el)` and `app.unmount()`); the channel to the host is the plain `ipc` the host hands over.
The `foreignScope` Vite plugin wraps the CSS of the single-file component in `@scope ([data-foreign-scope="stock"])`
at build time.

## Run it

```bash
bun install && make build    # once, from the repository root
cd examples/foreign-vue-remote
bun run server:dev           # Vite dev on :5175
bun run compile              # or build dist/, then
bun run preview              # serve it on :5175
bun run test                 # builds the remote and checks the manifest and the scoped CSS
```

Start the React remote on :5174 too, then the host (see the host's README), and press "Show the Vue remote". The framed page is loaded by the host's "Show the Vue frame" button. The
browser test of the pair (`make e2e-vue`, one engine at a time: `E2E_ENGINE=chrome|chromium|msedge|firefox|webkit`)
starts all three servers itself. The Svelte remote (`examples/foreign-svelte-remote`) has the same shape and its own test.

## What it shows

| File | What it shows |
| --- | --- |
| `.configs/builders/vite.config.ts` | `foreignScope`, `@vitejs/plugin-vue` and `federation` with `manifest: true` and `cssInjection: 'manual'`; an absolute `base` so chunks load from this origin |
| `src/expose.ts` | `ForeignApplication.from` with `create` returning the application |
| `src/application.ts` | `AbstractForeignApplication`: `doMount` serves `COUNT_ITEMS` with `ipc.bind` with the contract entry and mounts the Vue app, `doUnmount` unmounts it |
| `src/stock.vue` | `ipc.invoke` of `GET_AUTH_TOKEN`, `ipc.listen` to `THEME_CHANGED` (removed on unmount), and the component's CSS, with a `:root` rule the plugin rewrites to `:scope` |
| `src/env.d.ts` | The `*.vue` module type. `bun check` does not look inside a `.vue` file: its script is not type-checked here |
| `framed.html`, `src/framed.ts` | The same app as a framed page: `ForeignFrame.connect`, a vue-router memory history and `ForeignFrame.syncRoute` through a short adapter (vue-router has `currentRoute`, `afterEach` and `push`, not `state`, `subscribe` and `navigate`) |
| `src/framed-app.vue`, `src/*-page.vue` | The layout with its links and the three pages |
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
