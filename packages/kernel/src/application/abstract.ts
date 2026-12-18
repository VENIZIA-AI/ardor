import {
  ArtifactBindingKey,
  ArtifactTypes,
  MetadataRegistry,
} from '@venizia/ignis-kernel/metadata';
import type { BaseConfiguration, IArtifactIndex, TArtifactIndexInput } from '@venizia/ignis-kernel';
import { ArtifactApplication } from '@venizia/ignis-kernel/application';
import {
  type Binding,
  BindingKey,
  BindingScopes,
  getError,
  type TBindingKey,
  type TBindingScope,
  type TClass,
} from '@venizia/ignis-inversion';

import {
  CoreBindings,
  type IApplicationInfo,
  type IFeatureBase,
  type TValueOrPromise,
} from '#src/common/index';
import { ApplicationInfoGuard } from './info.guard.ts';

/** IGNIS types an index's configuration as `BaseConfiguration`; a plain `@configuration()` class has no such base, so the stereotype decides. */
const isConfigurationClass = (target: TClass<unknown>): target is TClass<BaseConfiguration> => {
  return (
    MetadataRegistry.getInstance().artifacts.get({ target })?.type === ArtifactTypes.CONFIGURATION
  );
};

/**
 * IGNIS's `ArtifactApplication` for a browser host: what `artifacts()` and `features()` list, or
 * `component()`, `service()`, `repository()` and `dataSource()` by hand, with options at registration. Each class defaults to
 * SINGLETON (`getDefaultScope`, IGNIS's server uses transient): a hook resolves on every render.
 */
export abstract class AbstractArdorApplication extends ArtifactApplication {
  constructor(opts?: { scope?: string }) {
    super({
      scope: opts?.scope ?? new.target.name,
      config: { bootChecks: { allowHotReload: true } },
    });
  }

  /** The application's own bindings; `preConfigure` runs it last, so they win over the listed and feature bindings. */
  abstract bindContext(): TValueOrPromise<void>;
  /** The `IApplicationInfo` that `preConfigure` binds under `CoreBindings.APPLICATION_INFO`. */
  abstract getAppInfo(): TValueOrPromise<IApplicationInfo>;

  /** The keys bound with `allowOverride: false`, each with the class that holds it; only `bindContext()` may replace them. */
  private readonly lockedKeys = new Map<TBindingKey, Function>();

  /** Every class this application registered, to tell a decorated class it never registered. */
  private readonly registered = new Set<unknown>();

  private hasStarted = false;

  /**
   * Binds the application, its info, the classes `artifacts()` and `features()` list, the features, `bindingList()` and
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

    // Least explicit first, so the most explicit wins: defaults, the listed classes and @provide,
    // features, bindingList(), bindContext().
    this.bindDefaults();
    const features = this.features();

    await this.registerArtifacts([this.artifacts(), ...this.featureIndexes({ features })]);
    const listedCount = this.registered.size;
    this.registerFeatures({ features });

    const bound = Object.entries(this.bindingList());

    for (const [name, target] of bound) {
      const key = BindingKey.build<unknown>({ key: name });
      const holder = this.lockedKeys.get(key);

      if (holder !== undefined) {
        throw getError({
          message: `[bindingList] '${key}' is held by ${holder.name} with allowOverride false, and bindingList() would replace it with ${target.name} | Bind it in bindContext() to override on purpose, or drop allowOverride: false`,
        });
      }

      this.getMetadataRegistry().setBindingKey({ target, key });
      this.registered.add(target);
      this.bind({ key }).toClass(target).setScope(BindingScopes.SINGLETON);
    }

    await this.bindContext();
    this.warnUnregistered({ listedCount });
  }

  /** A decorated class this application did not register is a binding never made; on a page with several applications the list holds their classes too, so it is a warning only when `artifacts()` and `features()` registered nothing. */
  private warnUnregistered(opts: { listedCount: number }): void {
    const names = MetadataRegistry.getInstance()
      .artifacts.list()
      .filter((target) => {
        return !this.registered.has(target);
      })
      .map((target) => {
        return typeof target === 'function' ? target.name : String(target);
      });

    if (names.length === 0) {
      return;
    }

    const log = opts.listedCount === 0 ? 'warn' : 'debug';
    this.logger[log](
      `[artifacts] ${this.constructor.name} did not register ${names.length} decorated class(es): ${names.join(', ')} | List them in artifacts() (AutoArtifacts lists the classes of this package's src) or register them by hand; a class of another application on the same page is listed too`,
    );
  }

  /**
   * Classes bound under literal keys before `bindContext()` runs. A key that holds a class declared
   * `allowOverride: false` throws; only `bindContext()` replaces it.
   */
  bindingList(): Record<string, TClass<unknown>> {
    return {};
  }

  /**
   * What this application registers, exactly: an index, a group such as `AutoArtifacts`, a
   * `{ when, index }` entry, or arrays of them, the same input as IGNIS's `configs.artifacts`.
   * Returning nothing registers nothing; stereotypes alone do not register a class.
   */
  artifacts(): TArtifactIndexInput {
    return [];
  }

  /** The feature packages this application mounts, bound under `CoreBindings.FEATURES`. */
  features(): Array<IFeatureBase> {
    return [];
  }

  /** The index of each feature: the classes it lists in `artifacts`, and its `configurations` as the index's configurations, so IGNIS applies `when` and `after` to them as to the application's own. */
  private featureIndexes(opts: { features: Array<IFeatureBase> }): Array<IArtifactIndex> {
    return opts.features.map((feature) => {
      const configurations: Array<TClass<BaseConfiguration>> = [];

      for (const target of feature.configurations ?? []) {
        if (!isConfigurationClass(target)) {
          throw getError({
            message: `[features] '${feature.name}' lists ${target.name} in configurations, which is not a @configuration() class | Decorate it with @configuration()`,
          });
        }

        configurations.push(target);
      }

      return {
        ...feature.artifacts,
        configurations: [...(feature.artifacts?.configurations ?? []), ...configurations],
      };
    });
  }

  /** Binds the features after the application's artifacts, so `bindingList()` and `bindContext()` still override what a feature provides. A name is unique. */
  private registerFeatures(opts: { features: Array<IFeatureBase> }): void {
    const { features } = opts;
    const names = new Set<string>();

    for (const feature of features) {
      if (names.has(feature.name)) {
        throw getError({
          message: `[features] Two features are named '${feature.name}' | A feature name is unique within an application`,
        });
      }

      names.add(feature.name);
    }

    this.bind({ key: CoreBindings.FEATURES }).toValue(features);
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
   * Runs `preConfigure` (which binds everything, `bindContext()` last),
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
    this.registered.add(target);
    const { key } = ArtifactBindingKey.resolve({ target, namespace, binding });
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
