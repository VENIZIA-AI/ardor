<h1 align="center">
  <a href="https://ardor.venizia.ai/extensions/foreign-applications/">
    <img src="../../docs/wiki/content/public/readme/example-foreign-remote.webp" alt="Foreign remote - An ARDOR app that runs inside another one, with its CSS kept to itself." width="100%">
  </a>
</h1>

An ARDOR app built with Module Federation and loaded by [foreign-host](../foreign-host/). It asks the
host for a token over IPC, answers the host's `COUNT_ITEMS` command from its own controller, follows the host's theme event, and keeps its CSS to itself: the
`foreignScope` Vite plugin wraps every stylesheet in `@scope ([data-foreign-scope="inventory"])` at
build time, after Tailwind 4 and the project's `postcss.config.mjs` have run.

## Run it

```bash
bun install && make build    # once, from the repository root
cd examples/foreign-remote
bun run server:dev           # Vite dev on :5174
bun run compile              # or build dist/, then
bun run preview              # serve it on :5174
bun run test                 # builds the remote three times and checks the manifest and the CSS
```

The browser test of the pair (`make e2e-foreign`, see the host's README) runs this remote in both modes.
Start the remote before the host (see the host's README). <http://localhost:5174> opens the remote on
its own page: it renders without a host, and a token request answers that no channel is open.

## What it shows

| File | What it shows |
| --- | --- |
| `.configs/builders/vite.config.ts` | `foreignScope`, `@tailwindcss/vite` and `federation` with `manifest: true`, `cssInjection: 'manual'` and no `filename`; an absolute `base` so chunks load from this origin |
| `postcss.config.mjs` | A project PostCSS plugin that adds `.postcss-marker`: it still runs, and its rule lands inside `@scope` |
| `src/expose.tsx` | `ForeignApplication.fromArdor`: starts the application, renders under `IPCChannelProvider`, stops on destroy |
| `src/channel.ts` | `IPCChannelHook.create` typed by the shared contract file (`foreign-host/contract`: the host's `ShellContract` and the remote's `InventoryContract`) |
| `src/controllers/inventory.controller.ts` | A `BaseIPCController` serving `COUNT_ITEMS`: the remote checks the host's args and answers `422 ipc.invalid` for bad ones |
| `src/application.ts` | The ARDOR application of the remote: the controller and `IPCComponent` |
| `src/inventory.tsx` | `invoke` of `GET_AUTH_TOKEN`, `listen` to `THEME_CHANGED`, a dialog portalled into `portalContainer` |
| `src/app.css` | Tailwind 4 and a `:root` rule, which the plugin rewrites to `:scope` |
| `src/__tests__/build.test.ts` | The real build: the manifest, the hashed entry name, and the scoped CSS |

The entry is `remoteEntry-<hash>.js`. The hash follows the content: a rebuild of unchanged source
keeps the name, a change gives a new one. `@module-federation/vite` turns itself off when
`NODE_ENV` is `test`, which `bun test` sets, so the test builds with
`MFE_VITE_NO_TEST_ENV_CHECK=true`.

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
