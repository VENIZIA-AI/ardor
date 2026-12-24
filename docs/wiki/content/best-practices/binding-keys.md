---
title: Binding keys and registration
description: Practical pitfalls for registering classes, replacing framework slots, and resolving bindings in ARDOR.
---

# Binding keys and registration

For the full list of `CoreBindings`, `LocalStorageKeys`, scoped keys, and `BindingKey.build<T>`, see the [Binding keys reference](../references/binding-keys). For typing values bound by hand and translation keys, see [Module augmentation](./module-augmentation).

A class has no key of yours to manage: resolve it by `{ target }` (`Ardor.useService({ target: X })`, `@inject({ target: X })`). Production builds rename classes, and the recorded key stays with the class rather than its name. Pin a custom key with `binding: { namespace, key }` on the stereotype if needed, and still resolve by `{ target }`.

## Common pitfalls

- **Registering a framework slot with `service()`.** `this.service(MyRestDataProvider)` binds `services.MyRestDataProvider`, which nothing reads. Bind your provider under its `CoreBindings` key in `bindContext()` ([Providers](../guides/core-concepts/providers#replace-one)).
- **Hand-wiring a default provider.** The application already binds them; bind only their options ([Configuration](../guides/core-concepts/configuration)).
- **Resolving before `start()`.** Keys do not exist until `start()` runs.
- **Assuming `bind().toClass()` is a singleton.** Bare `bind({ key })` is transient until `.setScope(BindingScopes.SINGLETON)`; stereotypes, by-hand methods, `bindingList()`, and `@provide` default to singleton.
- **Two classes on one key.** Unrelated classes colliding on one key throw at `start()`; a subclass may replace its parent. See [Auto boot errors](../guides/core-concepts/auto-boot-errors).
- **A decorated class that nothing lists.** A decorator alone registers nothing: list it in `artifacts()` or register it by hand.
- **Hard-coding a `CoreBindings` string.** Use the constant (the `@app/...` string is internal).

## Related

- [Binding keys reference](../references/binding-keys)
- [Services](./services)
- [Module augmentation](./module-augmentation)
