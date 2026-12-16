import { ArtifactGroup, MetadataRegistry } from '@venizia/ignis-kernel/metadata';
import { ArtifactApplication } from '@venizia/ignis-kernel/application';
import {
  type Binding,
  BindingKeys,
  BindingScopes,
  getError,
  type TBindingKey,
  type TBindingScope,
  type TClass,
} from '@venizia/ignis-inversion';

import {
  CoreBindings,
  type IApplicationInfo,
  type IArdorArtifactIndex,
  type IFeatureBase,
  type TValueOrPromise,
} from '@/common';
import { ApplicationInfoGuard } from './app-info';

/** The six kinds of an artifact index, as `ignis-artifacts generate` emits them. */
const ArtifactIndexKinds = [
  'configurations',
  'dataSources',
  'components',
  'repositories',
  'services',
  'controllers',
] as const satisfies ReadonlyArray<keyof IArdorArtifactIndex>;

/**
 * IGNIS's `ArtifactApplication` for a browser host: stereotype discovery, or `component()`, `service()`,
 * `repository()` and `dataSource()` by hand, with options at registration. Every kind defaults to
 * SINGLETON (`getDefaultScope`, IGNIS's server uses transient): a hook resolves on every render.
 */
export abstract class AbstractArdorApplication extends ArtifactApplication {
  constructor(opts?: { scope?: string }) {
    super({
      scope: opts?.scope ?? new.target.name,
      config: { discoverArtifacts: true, bootChecks: { allowHotReload: true } },
    });
  }

  /** The application's own bindings; `preConfigure` runs it last, so they win over discovered and feature bindings. */
  abstract bindContext(): TValueOrPromise<void>;
  /** The `IApplicationInfo` that `preConfigure` binds under `CoreBindings.APPLICATION_INFO`. */
  abstract getAppInfo(): TValueOrPromise<IApplicationInfo>;

  /** What `start()` resolved from `artifacts()`; unset when `preConfigure()` runs without it. */
  private resolvedIndexes: Array<IArdorArtifactIndex> | undefined;

  /** The keys bound with `allowOverride: false`, each with the class that holds it; only `bindContext()` may replace them. */
  private readonly lockedKeys = new Map<TBindingKey, Function>();

  preConfigure(): TValueOrPromise<void> {
    this.bind({ key: CoreBindings.APPLICATION_INSTANCE }).toValue(this);

    const info = this.getAppInfo();

    if (info instanceof Promise) {
      return info.then((resolved) => this.bindInfoAndArtifacts({ info: resolved }));
    }

    return this.bindInfoAndArtifacts({ info });
  }

  private async bindInfoAndArtifacts(opts: { info: IApplicationInfo }): Promise<void> {
    ApplicationInfoGuard.assert({ info: opts.info });
    this.bind({ key: CoreBindings.APPLICATION_INFO }).toValue(opts.info);

    // Least explicit first, so the most explicit wins: defaults, stereotypes and @provide, features,
    // bindingList(), bindContext().
    this.bindDefaults();
    this.assertIndexed({
      indexes: this.resolvedIndexes ?? this.artifacts(),
      discovered: new Set(MetadataRegistry.getInstance().artifacts.list()),
    });
    await this.registerDiscoveredArtifacts();
    this.registerFeatures({ features: this.features() });

    for (const [name, target] of Object.entries(this.bindingList())) {
      const key = BindingKeys.build<unknown>({ key: name });
      const holder = this.lockedKeys.get(key);

      if (holder !== undefined) {
        throw getError({
          message: `[bindingList] '${key}' is held by ${holder.name} with allowOverride false, and bindingList() would replace it with ${target.name} | Bind it in bindContext() to override on purpose, or drop allowOverride: false`,
        });
      }

      this.getMetadataRegistry().setBindingKey({ target, key });
      this.bind({ key }).toClass(target).setScope(BindingScopes.SINGLETON);
    }

    return this.bindContext();
  }

  /**
   * Classes bound under literal keys before `bindContext()` runs. A key that holds a class declared
   * `allowOverride: false` throws; only `bindContext()` replaces it.
   */
  bindingList(): Record<string, TClass<unknown>> {
    return {};
  }

  /**
   * The generated artifact indexes (`ignis-artifacts generate`). Discovery still binds every
   * stereotyped class; an index only holds each class by value and has `start()` check it.
   */
  artifacts(): Array<IArdorArtifactIndex> {
    return [];
  }

  /** The feature packages this application mounts, bound under `CoreBindings.FEATURES`. */
  features(): Array<IFeatureBase> {
    return [];
  }

  /**
   * `artifacts()` with each group replaced by its index. Resolving imports the modules, which
   * decorates their classes: it must finish before `registerArtifacts()` reads the discovery list.
   */
  private async resolveArtifactIndexes(): Promise<Array<IArdorArtifactIndex>> {
    const resolved: Array<IArdorArtifactIndex> = [];

    for (const entry of this.artifacts()) {
      if (!ArtifactGroup.isGroup(entry)) {
        resolved.push(entry);
        continue;
      }

      const index = await ArtifactGroup.resolveContent({ group: entry });
      resolved.push(index);
    }

    return resolved;
  }

  /**
   * Every class a flat index lists must be discovered, or its binding is silently never made. An
   * artifact group (`isArtifactGroup`) is not an index - its kind fields throw when read - so only
   * its inlined `content` is checked.
   */
  private assertIndexed(opts: {
    indexes: Array<IArdorArtifactIndex>;
    discovered: Set<unknown>;
  }): void {
    const { indexes, discovered } = opts;

    for (const entry of indexes) {
      const index: IArdorArtifactIndex | undefined = ArtifactGroup.isGroup(entry)
        ? entry.content
        : entry;

      if (!index) {
        continue;
      }

      for (const { field, targets } of AbstractArdorApplication.listsOf({ index })) {
        this.assertListed({ field, targets, discovered });
      }
    }
  }

  /** Every class list of an index: the six built-in fields, then `custom.<type>` for each defined type. */
  private static listsOf(opts: {
    index: IArdorArtifactIndex;
  }): Array<{ field: string; targets: ReadonlyArray<unknown> }> {
    const { index } = opts;

    return [
      ...ArtifactIndexKinds.map((field) => ({ field, targets: index[field] ?? [] })),
      ...Object.entries(index.custom ?? {}).map(([type, targets]) => ({
        field: `custom.${type}`,
        targets,
      })),
    ];
  }

  private assertListed(opts: {
    field: string;
    targets: ReadonlyArray<unknown>;
    discovered: Set<unknown>;
  }): void {
    const { field, targets, discovered } = opts;

    for (const [position, target] of targets.entries()) {
      // A cycle leaves `undefined` here: a bundler's eager class list is built while the module of
      // the class is still evaluating. Say so, rather than fail on `.name` below.
      if (typeof target !== 'function') {
        throw getError({
          message: `[artifacts] '${field}' lists an entry that is not a class (position ${position}) | Usually an import cycle: the module that imports the index (or @venizia/ignis-boot/auto) must not define decorated classes or be imported by them`,
        });
      }

      if (!discovered.has(target)) {
        throw getError({
          message: `[artifacts] '${field}' lists ${target.name}, which was never discovered | Decorate it with its stereotype and regenerate the index`,
        });
      }
    }
  }

  /**
   * Binds the features after the stereotypes, so `bindingList()` and `bindContext()` still override
   * what a feature provides. A name is unique, and every configuration and artifact a feature lists
   * must have been discovered: one that was not means its binding was silently never made.
   */
  private registerFeatures(opts: { features: Array<IFeatureBase> }): void {
    const { features } = opts;
    const discovered = new Set(MetadataRegistry.getInstance().artifacts.list());
    const names = new Set<string>();

    for (const feature of features) {
      if (names.has(feature.name)) {
        throw getError({
          message: `[features] Two features are named '${feature.name}' | A feature name is unique within an application`,
        });
      }

      names.add(feature.name);
      this.assertFeatureListed({ feature, discovered });
    }

    this.bind({ key: CoreBindings.FEATURES }).toValue(features);
  }

  private assertFeatureListed(opts: { feature: IFeatureBase; discovered: Set<unknown> }): void {
    const { feature, discovered } = opts;
    const configurations = feature.configurations ?? [];
    const lists = AbstractArdorApplication.listsOf({ index: feature.artifacts ?? {} });
    const entries = lists.flatMap(({ field, targets }) => {
      return targets.map((target, position) => {
        return { field, target, position };
      });
    });

    for (const target of configurations) {
      if (!discovered.has(target)) {
        throw getError({
          message: `[features] '${feature.name}' lists ${target.name}, which was never discovered | Decorate it with @configuration() and import its module before start()`,
        });
      }
    }

    for (const { field, target, position } of entries) {
      if (typeof target !== 'function') {
        throw getError({
          message: `[features] '${feature.name}' lists an entry in artifacts.${field} that is not a class (position ${position}) | Usually an import cycle: the feature module must not be imported by the classes it lists`,
        });
      }

      if (!discovered.has(target)) {
        throw getError({
          message: `[features] '${feature.name}' lists ${target.name} in artifacts.${field}, which was never discovered | Decorate it with its stereotype and import its module before start()`,
        });
      }
    }
  }

  /** Runs after `preConfigure` in `start()`; empty by default, for a subclass to override. */
  postConfigure(): TValueOrPromise<void> {}

  /**
   * The bindings a framework layer supplies before anything of the application, so a stereotype, a
   * `@provide` method, a feature, `bindingList()` or `bindContext()` under the same key replaces
   * them. Runs once `APPLICATION_INSTANCE` and `APPLICATION_INFO` are bound. Empty here: the
   * `BaseArdorApplication` of `@venizia/ardor-admin` binds the default providers.
   */
  protected bindDefaults(): void {}

  /**
   * Resolves the artifact indexes, runs `preConfigure` (which binds everything, `bindContext()` last),
   * then the shared sweeps in IGNIS's order so each component's `configure(options)` and `binding()`
   * run, then `postConfigure`. A class registered after the sweeps is never configured.
   */
  async start() {
    const result = await this.resolveArtifactIndexes();
    this.resolvedIndexes = result;
    await this.runApplicationHook({
      name: 'preConfigure',
      hook: () => {
        return this.preConfigure();
      },
    });
    await this.registerConfigurations();
    await this.registerDataSources();
    await this.registerComponents();
    await this.registerContributedDataSources();
    await this.runApplicationHook({
      name: 'postConfigure',
      hook: () => {
        return this.postConfigure();
      },
    });
  }

  /** SINGLETON for every kind: a hook resolves on every render, and a TRANSIENT service would be a new instance each time. */
  protected override getDefaultScope(): TBindingScope {
    return BindingScopes.SINGLETON;
  }

  /** Adds the lock of `allowOverride: false` to IGNIS's registration: only `bindContext()` may replace the key. */
  protected override registerArtifact<Base>(
    opts: Parameters<ArtifactApplication['registerArtifact']>[0] & { target: TClass<Base> },
  ): Binding<Base> {
    const declared = MetadataRegistry.getInstance().artifacts.get({ target: opts.target });
    const binding = super.registerArtifact(opts);

    if ((opts.opts?.allowOverride ?? declared?.allowOverride) === false) {
      this.lockedKeys.set(binding.key, opts.target);
    }

    return binding;
  }
}
