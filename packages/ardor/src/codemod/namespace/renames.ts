/** A member of a class: `ValueUtility.isDefined` is `{ owner: 'ValueUtility', member: 'isDefined' }`. */
export interface IMemberTarget {
  owner: string;
  member: string;
}

/** The packages whose exports the codemod rewrites. Anything else with the same name is left alone. */
export class NamespaceModules {
  static readonly UMBRELLA = '@venizia/ardor';

  static readonly SCHEME_SET = new Set([
    NamespaceModules.UMBRELLA,
    '@venizia/ardor-kernel',
    '@venizia/ardor-react',
    '@venizia/ardor-admin',
    '@venizia/ardor/repository',
    '@venizia/ardor-kernel/repository',
  ]);

  static isValid(value: string): boolean {
    return this.SCHEME_SET.has(value);
  }
}

/**
 * The bare functions that became static members of a class (removed after 0.4.6). The class
 * is exported by the package that exported the function, so an import is rewritten in place.
 */
export class FunctionRenames {
  static readonly TARGETS: Readonly<Record<string, IMemberTarget>> = {
    getRuntimeConfig: { owner: 'RuntimeConfig', member: 'get' },
    createAppDispatch: { owner: 'DispatchHook', member: 'create' },
    createAppSelectors: { owner: 'SelectorHook', member: 'create' },
    resolveApplicationProviders: { owner: 'ApplicationProvider', member: 'resolve' },
    hasPendingFeatureMessages: { owner: 'Feature', member: 'hasPendingMessages' },
    loadFeatureMessages: { owner: 'Feature', member: 'loadMessages' },
  };

  static find(opts: { name: string }): IMemberTarget | undefined {
    return Object.hasOwn(this.TARGETS, opts.name) ? this.TARGETS[opts.name] : undefined;
  }
}

/** Every hook the `Ardor` namespace of `@venizia/ardor` holds. */
export class HookRenames {
  static readonly OWNER = 'Ardor';

  static readonly NAMES = new Set([
    'useApplicationContainer',
    'useApplicationContext',
    'useApplicationLogger',
    'useAutosave',
    'useBeforeUnload',
    'useBreakpoint',
    'useComponent',
    'useConfiguration',
    'useConfirm',
    'useCopyToClipboard',
    'useDebounce',
    'useDocumentTitle',
    'useDocumentVisibility',
    'useElementSize',
    'useFeatures',
    'useHtmlLang',
    'useInjectable',
    'useIntersection',
    'useMediaQuery',
    'useMenuEntries',
    'useNotifyError',
    'useOnlineStatus',
    'useProvider',
    'useRefreshToken',
    'useRepository',
    'useRequestHeaderLocale',
    'useResizeEffect',
    'useRoles',
    'useService',
    'useStoredState',
    'useTranslate',
    'useUntypedTranslate',
    'useWindowDimensions',
  ]);

  static find(opts: { name: string }): IMemberTarget | undefined {
    return this.NAMES.has(opts.name) ? { owner: this.OWNER, member: opts.name } : undefined;
  }
}

/** Types that became a plain type (removed after 0.4.6). The replacement is the exact old definition. */
export class TypeRenames {
  static readonly TARGETS: Readonly<Record<string, string>> = {
    NumberIdType: 'number',
    StringIdType: 'string',
    NullableType: 'undefined | null | void',
  };

  static find(opts: { name: string }): string | undefined {
    return Object.hasOwn(this.TARGETS, opts.name) ? this.TARGETS[opts.name] : undefined;
  }
}

/** Types now exported under another name by the same packages: the import and each use are renamed. */
export class TypeExportRenames {
  static readonly TARGETS: Readonly<Record<string, string>> = {
    ISendResponse: 'INetworkResponse',
    IAuthUser: 'IStoredAuthUser',
    IArdorArtifactIndex: 'IArtifactIndex',
    IApplication: 'IArdorApplicationProps',
    IReactAdminDataProvider: 'TReactAdminDataProvider',
    IReactAdminAuthProvider: 'TReactAdminAuthProvider',
    ValueOf: 'TValueOf',
    ValueOrPromise: 'TValueOrPromise',
    IHttpCallOptions: 'IHTTPCallOptions',
    IHttpDataSourceSettings: 'IHTTPDataSourceSettings',
    IHttpReadResult: 'IHTTPReadResult',
    IHttpRequestContext: 'IHTTPRequestContext',
    IHttpSearchResult: 'IHTTPSearchResult',
    IHttpUnauthorizedInfo: 'IHTTPUnauthorizedInfo',
    IHttpWriteResult: 'IHTTPWriteResult',
    THttpBody: 'THTTPBody',
    THttpExtraQuery: 'THTTPExtraQuery',
    THttpFetch: 'THTTPFetch',
    THttpReadShape: 'THTTPReadShape',
    THttpRepositoryPaths: 'THTTPRepositoryPaths',
  };

  static find(opts: { name: string }): string | undefined {
    return Object.hasOwn(this.TARGETS, opts.name) ? this.TARGETS[opts.name] : undefined;
  }
}

/** Classes now exported under another name by the same packages: the import and each use are renamed. */
export class ClassRenames {
  static readonly TARGETS: Readonly<Record<string, string>> = {
    SelectorHooks: 'SelectorHook',
    DispatchHooks: 'DispatchHook',
    ApplicationProviders: 'ApplicationProvider',
    Features: 'Feature',
    StorageCodecs: 'StorageCodec',
    BindingKeys: 'BindingKey',
    ArtifactBindingKeys: 'ArtifactBindingKey',
    HttpDataSource: 'HTTPDataSource',
    HttpExtraRequest: 'HTTPExtraRequest',
    HttpReadShapes: 'HTTPReadShapes',
    HttpRepository: 'HTTPRepository',
  };

  static find(opts: { name: string }): string | undefined {
    return Object.hasOwn(this.TARGETS, opts.name) ? this.TARGETS[opts.name] : undefined;
  }
}

/** Static members renamed in place, by class: `BrowserFile.toDataUrl` is now `BrowserFile.toDataURL`. */
export class MemberRenames {
  static readonly TARGETS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    BrowserFile: { toDataUrl: 'toDataURL' },
  };

  static isOwner(opts: { name: string }): boolean {
    return Object.hasOwn(this.TARGETS, opts.name);
  }

  static find(opts: { owner: string; member: string }): string | undefined {
    const members = Object.hasOwn(this.TARGETS, opts.owner) ? this.TARGETS[opts.owner] : undefined;

    return members && Object.hasOwn(members, opts.member) ? members[opts.member] : undefined;
  }
}

/**
 * Constructor options renamed in place, by class, with the field of the same name: the key in
 * `new Owner({ ... })`, in `super({ ... })` of a subclass the file declares, and `this.key` there.
 * Any other key or property with an old name, in a file that imports the class, is listed.
 */
export class OptionRenames {
  static readonly TARGETS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    DefaultNetworkRequestService: { baseUrl: 'baseURL' },
    HttpDataSource: { baseUrl: 'baseURL' },
    HTTPDataSource: { baseUrl: 'baseURL' },
  };

  static isOwner(opts: { name: string }): boolean {
    return Object.hasOwn(this.TARGETS, opts.name);
  }

  /** The renamed options of a class, old name to new; empty for a class with none. */
  static optionsOf(opts: { owner: string }): Readonly<Record<string, string>> {
    return (Object.hasOwn(this.TARGETS, opts.owner) ? this.TARGETS[opts.owner] : undefined) ?? {};
  }

  static find(opts: { owner: string; option: string }): string | undefined {
    const options = OptionRenames.optionsOf({ owner: opts.owner });

    return Object.hasOwn(options, opts.option) ? options[opts.option] : undefined;
  }
}

/** The hooks whose duration option changed from milliseconds to `{ value, unit }`, and the option's old and new name. */
export class HookDurations {
  static readonly OPTIONS: Readonly<Record<string, { oldName: string; newName: string }>> = {
    useCopyToClipboard: { oldName: 'resetMs', newName: 'reset' },
    useStoredState: { oldName: 'writeDelayMs', newName: 'writeDelay' },
    useDebounce: { oldName: 'delay', newName: 'delay' },
    useAutosave: { oldName: 'interval', newName: 'interval' },
  };

  static isHook(opts: { name: string }): boolean {
    return Object.hasOwn(this.OPTIONS, opts.name);
  }

  static optionOf(opts: { hook: string }): { oldName: string; newName: string } | undefined {
    return Object.hasOwn(this.OPTIONS, opts.hook) ? this.OPTIONS[opts.hook] : undefined;
  }
}

/** Exports and members removed with no code the codemod can write in their place. */
export class RemovedNames {
  private static readonly TO_ERROR =
    'use HTTPResponseReader.toApplicationError({ response, rootKey: NetworkResponseReader.ERROR_ROOT_KEY }) from @venizia/ignis-helpers/core';

  static readonly EXPORTS: Readonly<Record<string, string>> = {
    HeaderConstants:
      'use HTTP.Headers from @venizia/ignis-helpers/common: the names are the same except X_AUTH_PROVIDER (AUTH_PROVIDER) and X_LOCALE (LOCALE); the two regular expressions have no replacement',
    NetworkHeaders:
      'use HTTPHeader from @venizia/ignis-helpers/core: HTTPHeader.merge({ layers }) answers a Headers object, with a later layer replacing an earlier one in any case',
    Authentication: 'write the scheme you need, or read App.TOKEN_TYPE for "Bearer"',
    AuthRecovery:
      'use AuthRecoveryHelper, the new name (it has no logger option: it logs under its own name)',
    isObject: 'write typeof value === "object" && value !== null && !Array.isArray(value)',
    isValidDate: 'write !Number.isNaN(new Date(value).valueOf())',
    isEditableTarget: 'check the event target in your own code',
    TDataCount: 'declare the shape you need',
    ISyncFC: 'write the function type, (props: TProps) => ReactNode',
    useInjectableContainer: 'call useApplicationContainer, the new name',
    useSizer:
      'use useElementSize({ ref, box: "border-box", round: true }) with a ref in place of the id',
  };

  /** Class name to removed static member to the reason. */
  static readonly MEMBERS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    App: { DEFAULT_LOCALE: 'the i18n provider defaults to "en"; set the locale you need yourself' },
    ValueUtility: {
      isObject: 'write typeof value === "object" && value !== null && !Array.isArray(value)',
      isValidDate: 'write !Number.isNaN(new Date(value).valueOf())',
    },
    NetworkResponseReader: { toError: RemovedNames.TO_ERROR },
    ResponseReader: { toError: RemovedNames.TO_ERROR },
  };

  /** A property removed from the list filter: listed in a file that imports one of `owners`, as the file may use it. */
  static readonly PROPERTIES: Readonly<
    Record<string, { owners: ReadonlySet<string>; reason: string }>
  > = {
    offset: {
      owners: new Set(['IListFilter', 'ListFilterBuilder']),
      reason: 'the list filter has no offset, use skip',
    },
  };

  static findExport(opts: { name: string }): string | undefined {
    return Object.hasOwn(this.EXPORTS, opts.name) ? this.EXPORTS[opts.name] : undefined;
  }

  static findMember(opts: { owner: string; member: string }): string | undefined {
    const members = Object.hasOwn(this.MEMBERS, opts.owner) ? this.MEMBERS[opts.owner] : undefined;

    return members && Object.hasOwn(members, opts.member) ? members[opts.member] : undefined;
  }
}

/** The kernel logger stack that IGNIS's browser-safe `core` entry replaces. */
export class LoggerRenames {
  static readonly CORE_MODULE = '@venizia/ignis-helpers/core';

  /** Same name, same shape, other package: only the import moves. */
  static readonly MOVED = new Set(['BaseHelper', 'LogLevels', 'ILogger', 'TLogLevel']);

  /** The class the kernel's `Logger` is replaced by in `Logger.getInstance(...)` and `new Logger(...)`: `LoggerFactory.getLogger([scope])`. */
  static readonly FACTORY = 'LoggerFactory';

  /** The type a `Logger` annotation becomes. */
  static readonly TYPE = 'ILogger';
}
