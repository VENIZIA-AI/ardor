<h1 align="center">
  <a href="https://ardor.venizia.ai/references/data-provider">
    <img src="../../docs/wiki/content/public/readme/example-ipc-data-provider.webp" alt="IPC data provider - The react-admin data calls over a transport that is not HTTP." width="100%">
  </a>
</h1>

`DefaultRestDataProvider.request` overridden for a transport that is not HTTP - the pattern a desktop
shell (Tauri's `invoke`, an Electron bridge, a Worker port) uses while keeping the same
`IDataProvider` shape every hook and service expects. It runs as a plain Bun script.

## Run it

```bash
bun install && make build   # once, from the repository root
cd examples/ipc-data-provider
bun run server:dev
```

## What it shows

Only `request()` is replaced (every react-admin method and `send()` end in it), the transport is injected under `TransportBindings.TRANSPORT`, and `bindContext()` binds the provider under `CoreBindings.DEFAULT_REST_DATA_PROVIDER`
in one line: every other default provider stays. Filter mapping, `value()` and the react-admin methods still come from
the base class.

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
