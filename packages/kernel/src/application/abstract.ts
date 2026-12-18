import {
  ArtifactBindingKeys,
  ArtifactGroup,
  MetadataRegistry,
} from '@venizia/ignis-kernel/metadata';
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
} from '#src/common/index';
import { ApplicationInfoGuard } from './info.guard.ts';

/** How an index or a feature words the error of an entry that is not a class, or was never discovered. */
interface IListOwner {
  prefix: string;
  subject: string;
  place: string;
  notClassHint: string;
  missingHint: string;
}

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
      config: { bootChecks: { allowHotReload: true } },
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

  private hasStarted = false;

  /**
   * Binds the application, its info, the discovered classes, the features, `bindingList()` and
   * `bindContext()`. It does not run the sweeps that configure components: only `start()` does.
   */
  preConfigure(): TValueOrPromise<void> {
    this.bind({ key: CoreBindings.APPLICATION_INSTANCE }).toValue(this);

    return this.bindAll();
  }

  private async bindAll(): Promise<void> {
    const info = await this.getAppInfo();

    await this.bindInfoAndArtifacts({ info });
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

    const listed = Object.entries(this.bindingList());

    for (const [name, target] of listed) {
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

    await this.bindContext();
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
    const entries = this.artifacts();

    for (const entry of entries) {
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

      const lists = AbstractArdorApplication.listsOf({ index });

      for (const { field, targets } of lists) {
        AbstractArdorApplication.assertListed({
          owner: AbstractArdorApplication.indexOwner({ field }),
          field,
          targets,
          discovered,
        });
      }
    }
  }

  /** Every class list of an index: the six built-in fields, then `custom.<type>` for each defined type. */
  private static listsOf(opts: {
    index: IArdorArtifactIndex;
  }): Array<{ field: string; targets: ReadonlyArray<unknown> }> {
    const { index } = opts;
    const builtIn = ArtifactIndexKinds.map((field) => {
      return { field, targets: index[field] ?? [] };
    });
    const custom = Object.entries(index.custom ?? {}).map(([type, targets]) => {
      return { field: `custom.${type}`, targets };
    });

    return [...builtIn, ...custom];
  }

  private static indexOwner(opts: { field: string }): IListOwner {
    return {
      prefix: '[artifacts]',
      subject: `'${opts.field}'`,
      place: '',
      notClassHint:
        'Usually an import cycle: the module that imports the index (or @venizia/ignis-boot/auto) must not define decorated classes or be imported by them',
      missingHint: 'Decorate it with its stereotype and regenerate the index',
    };
  }

  private static featureOwner(opts: { feature: IFeatureBase; field: string }): IListOwner {
    return {
      prefix: '[features]',
      subject: `'${opts.feature.name}'`,
      place: ` in artifacts.${opts.field}`,
      notClassHint:
        'Usually an import cycle: the feature module must not be imported by the classes it lists',
      missingHint: 'Decorate it with its stereotype and import its module before start()',
    };
  }

  /** One check for an index and for a feature: every entry is a class, and was discovered. The owner words the message. */
  private static assertListed(opts: {
    owner: IListOwner;
    field: string;
    targets: ReadonlyArray<unknown>;
    discovered: Set<unknown>;
  }): void {
    const { owner, targets, discovered } = opts;
    const positions = targets.entries();

    for (const [position, target] of positions) {
      // A cycle leaves `undefined` here: a bundler's eager class list is built while the module of
      // the class is still evaluating. Say so, rather than fail on `.name` below.
      if (typeof target !== 'function') {
        throw getError({
          message: `${owner.prefix} ${owner.subject} lists an entry${owner.place} that is not a class (position ${position}) | ${owner.notClassHint}`,
        });
      }

      if (!discovered.has(target)) {
        throw getError({
          message: `${owner.prefix} ${owner.subject} lists ${target.name}${owner.place}, which was never discovered | ${owner.missingHint}`,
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

    for (const target of configurations) {
      if (!discovered.has(target)) {
        throw getError({
          message: `[features] '${feature.name}' lists ${target.name}, which was never discovered | Decorate it with @configuration() and import its module before start()`,
        });
      }
    }

    for (const { field, targets } of lists) {
      AbstractArdorApplication.assertListed({
        owner: AbstractArdorApplication.featureOwner({ feature, field }),
        field,
        targets,
        discovered,
      });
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
   * run, then `postConfigure`. A class registered after the sweeps is never configured. An application
   * starts once: a second call throws, because the sweeps would skip every key they already hold.
   */
  async start(): Promise<void> {
    if (this.hasStarted) {
      throw getError({
        message: `[start] ${this.constructor.name} was already started | A start that failed leaves the application half bound too: create a new instance to start again`,
      });
    }

    this.hasStarted = true;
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

  /**
   * Adds the lock of `allowOverride: false` to IGNIS's registration: a key a class holds with the lock is
   * not taken by another class (a subclass included), only `bindContext()` may replace it. Re-declaring
   * the same class is the hot-reload case and passes.
   */
  protected override registerArtifact<Base>(
    opts: Parameters<ArtifactApplication['registerArtifact']>[0] & { target: TClass<Base> },
  ): Binding<Base> {
    const { target, namespace } = opts;
    const declared = MetadataRegistry.getInstance().artifacts.get({ target });
    const binding = opts.opts?.binding ?? declared?.binding;
    const { key } = ArtifactBindingKeys.resolve({ target, namespace, binding });
    const holder = this.lockedKeys.get(key);

    if (
      holder !== undefined &&
      !AbstractArdorApplication.isSameDeclaration({ left: holder, right: target })
    ) {
      throw getError({
        message: `[registerArtifacts] '${key}' is held by ${holder.name} with allowOverride false, and ${target.name} would replace it | Give one of them another key, or bind the intended one in bindContext()`,
      });
    }

    const registered = super.registerArtifact(opts);

    if ((opts.opts?.allowOverride ?? declared?.allowOverride) === false) {
      this.lockedKeys.set(registered.key, target);
    }

    return registered;
  }

  private static isSameDeclaration(opts: { left: Function; right: Function }): boolean {
    const { left, right } = opts;

    return left === right || (left.name === right.name && String(left) === String(right));
  }
}
