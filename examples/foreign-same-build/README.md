# Foreign same-build

An ARDOR shell with a hash router (the router react-admin builds) that shows three ARDOR modules (one is a react-admin `ArdorApplication`) built **in the same bundle**. There is no federation: the list names each module with `load: () => import('...')`.

Each module is its own ARDOR application (`ForeignApplication.fromArdor` with `ForeignReact.render`) and has a memory router of its own on the `basePath` the shell gave it, kept on the shell's route with `ForeignNavigation.syncRoute` (`src/modules/module-router.tsx`). The shell passes `location` and `navigate` to `ForeignOutlet` and is the only writer of the address bar. It asks the leave check before the user leaves a module. The shell serves one command, `shell.navigate`, so that a module opens a screen of the shell or of another module without writing the address bar itself.

```bash
bun install && make build    # from the repository root: the examples run on the built packages
cd examples/foreign-same-build
bun run server:dev           # the shell on :5179
bun run test                 # the shell application starts
```

The browser checks run with `make e2e-same-build` from the repository root (`scripts/e2e/same-build.e2e.ts`).
