<h1 align="center">
  <a href="https://ardor.venizia.ai">
    <img src="../docs/wiki/content/public/readme/examples.webp" alt="ARDOR examples - Runnable projects, from one list page to apps inside apps." width="100%">
  </a>
</h1>

Runnable projects for ARDOR. Each folder has its own README.

## Run one

The examples run against the local packages, so build those first:

```bash
bun install && make build
cd examples/5-mins-qs
bun run server:dev    # the stub API on :3100 (sign in with admin / admin) and Vite on :5173
```

The [Quickstart](https://ardor.venizia.ai/guides/get-started/5-minute-quickstart) builds `5-mins-qs` file by file.

## The examples

| Example | What it shows |
| :--- | :--- |
| [5-mins-qs](5-mins-qs/) | The smallest app that runs: sign-in, a resource list, a repository resolved with `useRepository`, against a stub API |
| [foreign-host](foreign-host/) | An ARDOR shell that loads an ARDOR remote through Module Federation and serves it a command and an event over IPC |
| [foreign-remote](foreign-remote/) | The remote: `ForeignApplication.fromArdor`, the channel hook, CSS scoped at build time with Tailwind 4 and a project `postcss.config` |
| [foreign-next-app](foreign-next-app/) | A Next.js app (App Router) shown in an iframe: `ForeignFrame.connect` in a client component and an adapter so `syncRoute` drives the Next router |
| [foreign-preact-remote](foreign-preact-remote/) | A remote written in Preact: `render` and `render(null)`, no Preact plugin, CSS scoped at build time |
| [foreign-same-build](foreign-same-build/) | A shell with a hash router that shows three ARDOR modules built in the same bundle (`load: () => import(...)`), each with a router of its own, and `shell.navigate` to open a screen from a module |
| [foreign-svelte-remote](foreign-svelte-remote/) | A remote written in Svelte 5: the same two calls as the Vue remote, `mount` and `unmount`, and CSS scoped at build time |
| [foreign-vue-remote](foreign-vue-remote/) | A remote written in Vue 3: `ForeignApplication.from` with a hand-written mount and unmount, the channel, CSS scoped at build time |
| [ipc-data-provider](ipc-data-provider/) | `DefaultRestDataProvider.request` over a transport that is not HTTP, the pattern of a desktop shell |
| [shell](shell/) | A thin shell over two feature packages: role-based permissions, a menu filtered by access, a gated route, a public page, a lazy locale |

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
