# ipc-data-provider

`DefaultRestDataProvider.request` overridden for a transport that is not HTTP - the pattern a desktop
shell (Tauri's `invoke`, an Electron bridge, a Worker port) uses while keeping the same
`IDataProvider` shape every hook and service expects. Runs as a plain Bun script:

```bash
bun install && make build   # from the repository root: the example runs on the built packages
cd examples/ipc-data-provider
bun run server:dev
```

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
