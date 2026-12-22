<h1 align="center">
  <a href="https://ardor.venizia.ai/extensions/foreign-applications/">
    <img src="../../docs/wiki/content/public/readme/example-foreign-same-build.webp" alt="Foreign apps in one build - Three modules in one bundle, each with a router of its own." width="100%">
  </a>
</h1>

An ARDOR shell with a hash router (the router react-admin builds) that shows three ARDOR modules (one is a react-admin `ArdorApplication`) built **in the same bundle**. There is no federation: the list names each module with `load: () => import('...')`.

## Run it

```bash
bun install && make build    # once, from the repository root
cd examples/foreign-same-build
bun run server:dev           # the shell on :5179
bun run test                 # the shell application starts
```

Open <http://localhost:5179>.

## What it shows

- Each module is its own ARDOR application (`ForeignApplication.fromArdor` with `ForeignReact.render`).
- Each has a memory router of its own on the `basePath` the shell gave it, kept on the shell's route with `ForeignNavigation.syncRoute` (`src/modules/module-router.tsx`).
- The shell passes `location` and `navigate` to `ForeignOutlet` and is the only writer of the address bar. It asks the leave check before the user leaves a module.
- The shell serves one command, `shell.navigate`, so that a module opens a screen of the shell or of another module without writing the address bar itself.

## Browser test

The browser checks run with `make e2e-same-build` from the repository root (`scripts/e2e/same-build.e2e.ts`).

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
