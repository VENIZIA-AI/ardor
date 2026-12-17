---
title: 0.5.1
version: 0.5.1
packages: ['@venizia/ardor-kernel', '@venizia/ardor-react', '@venizia/ardor-admin', '@venizia/ardor']
summary: 'ARDOR 0.5.1 builds its application on the IGNIS artifact application, so a component takes options when you register it.'
highlights:
  - 'The application extends the IGNIS `ArtifactApplication`, and a component takes options at registration'
  - '`start()` configures every configuration, data source and component, and an application starts once'
  - 'A `when` may answer with a promise'
---

ARDOR 0.5.1 moves the registration code of `AbstractArdorApplication` onto the IGNIS `ArtifactApplication`. You still register with `service()`, `repository()`, `dataSource()` and `component()`, or by stereotype, and it needs the IGNIS 0.5.1 packages. Two entries below change what your code must do.

## Breaking
- **Registration by hand follows the IGNIS rules** `registration-on-ignis` (`@venizia/ardor-kernel`, `@venizia/ardor`): `service()`, `repository()`, `dataSource()` and `component()` now come from the IGNIS `ArtifactApplication`. Three things differ. The per-call `scope` option is gone: a class keeps the scope its stereotype declares, and every kind defaults to SINGLETON. `IArtifactRegistration` is removed with it. `registerArtifacts()` is now IGNIS's `registerArtifacts(index)`: it takes an index and returns a promise, where ARDOR's took nothing and returned `void`. `repository()`, `dataSource()` and `component()` now check the class against the IGNIS base shape (`IBaseRepository`, `IDataSource`, `BaseComponent`), so a plain class no longer compiles. Two different classes on one key are refused at `start()` unless one extends the other, so swap a service with `class FakeEmail extends EmailService` or with `this.bind({ key }).toClass(FakeEmail)`. A class that is registered again with the same name and the same source (a re-evaluated module) passes even with `allowOverride: false`; another class on that key is refused. `@provide` methods are bound only on `@configuration()` and `@component()` classes. `BaseProvider`, `BaseService` and `BaseComponent` are the IGNIS classes, re-exported under the same names.
- **`start()` configures every configuration, data source and component, and runs once** `start-configures-artifacts` (`@venizia/ardor-kernel`, `@venizia/ardor`): `start()` now builds each class registered under `configurations.`, `datasources.` or `components.` and calls its `configure(options)`, before `postConfigure()`. Before, nothing was built until first use. A constructor with side effects, or an injection that cannot resolve, now fails at `start()`, and a component cannot read a key you bind in `postConfigure()`. `preConfigure()` now returns a promise and only binds: it does not configure components, so read configured components after `start()`. A second `start()` on one instance throws `[start] <Name> was already started`; create a new instance. Each component also logs `START | Binding component` and `DONE | Binding component` at info level.

## Added
- **A component takes options when you register it** `component-options` (`@venizia/ardor-kernel`, `@venizia/ardor`): `this.component(Chat, { options: { room: 'lobby' } })` passes the options to the component's `configure(options)` at `start()`, and the options you pass win over the ones bound under the component's key. A component found by stereotype is configured the same way, from its key.

## Changed
- **A `when` may answer with a promise** `async-when` (`@venizia/ardor-kernel`, `@venizia/ardor`): `start()` waits for it, so an `async` condition on `@service({ when })` now works. Before, a promise was an error that said the condition must answer at once. A `when` that throws still stops `start()`, with a message that names the class.
