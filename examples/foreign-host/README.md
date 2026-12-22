<h1 align="center">
  <a href="https://ardor.venizia.ai/extensions/foreign-applications/">
    <img src="../../docs/wiki/content/public/readme/example-foreign-host.webp" alt="Foreign host - A shell that loads another ARDOR app and talks to it." width="100%">
  </a>
</h1>

An ARDOR shell that loads [foreign-remote](../foreign-remote/), an ARDOR app built and served on its
own, through Module Federation. The shell serves the remote one command over IPC (`GET_AUTH_TOKEN`) and calls one command of the remote (`COUNT_ITEMS`)
and sends it one event (`THEME_CHANGED`). Both sides type the channel from one contract,
`src/contract.ts`, which this package exports as `foreign-host/contract`.

## Run it

```bash
bun install && make build    # once, from the repository root
cd examples/foreign-remote
bun run server:dev           # the remote on :5174 (or: bun run compile && bun run preview)
cd ../foreign-host
bun run server:dev           # the host on :5173
bun run test                 # the controller answers GET_AUTH_TOKEN, the broadcast reaches the remote
```

Each server needs a terminal of its own. Start the remote first: the host reads its `mf-manifest.json` from `http://localhost:5174`.

Open <http://localhost:5173>. The host text stays 16px while the remote renders at 40px: the remote's
CSS is scoped to its own elements. "Ask the host for a token" calls `GET_AUTH_TOKEN`; "Count the items of the remote" calls `COUNT_ITEMS` on the typed channel (`ForeignOutlet<typeof InventoryContract>`) and shows the answer; "Theme" sends
`THEME_CHANGED` to every open channel; "Open dialog" renders into the remote's portal container at the
end of `<body>`, still styled by the remote. "Hide the remote" unmounts the outlet and "Show the remote"
mounts it again.

## What it shows

| File | What it shows |
| --- | --- |
| `src/contract.ts` | `IPCContract.define` twice: `ShellContract` (one command, one event) and `InventoryContract` (the remote's `COUNT_ITEMS`, args checked by its controller); names in `ConstClass` classes, hand-written Standard Schema checks |
| `src/controllers/shell.controller.ts` | A `BaseIPCController` with `@controller({ transport: ControllerTransports.IPC })` serving `GET_AUTH_TOKEN` |
| `src/remotes.ts` | The list of remotes: one `ForeignFederation.remote` pointing at the remote's `mf-manifest.json` |
| `src/application.ts` | The controller, `IPCComponent` and `ForeignComponent` with the remotes and the loading fallback |
| `src/main.tsx` | `ForeignHostProvider` and `ForeignOutlet` in the application's context; the theme button calls `IPCServer.broadcast`; a button hides and shows the outlet |
| `src/__tests__/application.test.ts` | The application boots and binds the channel server; the channel itself is checked in Chrome by `make e2e-foreign` |

The shell is an `AbstractArdorApplication` with no react-admin: an app that is a `BaseArdorApplication`
under `ArdorApplication` registers the same three classes and renders the outlet in a page.
A deployed remote serves `mf-manifest.json` with `cache-control: no-cache`, so a new build is read
after a deploy (`vite preview` already does).

## Browser test

`make e2e-foreign` from the repository root (after `make build`) runs `scripts/e2e/foreign.e2e.ts` in
Google Chrome. It starts the remote with `vite build` and `vite preview`, then with `vite dev`, and this
host with `vite dev`, on the ports above, and stops them at the end, so 5173 and 5174 must be free. In each
mode it checks the token answer, the theme event, the remote at 40px next to the host at 16px, dark mode from
the event and from a `dark` class on `<html>`, and the portal dialog; in preview, 100 hide and show cycles
leave Chrome's listener and node counts and the stylesheet links where they were; and both modes compute the
same styles. `CHROME_BIN` points it at another Chrome. CI runs it in the job "Browser test (Chrome)".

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
