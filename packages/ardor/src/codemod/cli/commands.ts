import { AuthOptionsTransform } from '../auth-options/transform.ts';
import { BaseApplicationTransform } from '../base-application/transform.ts';
import { BuildInfoOptionsTransform } from '../build-info-options/transform.ts';
import { DefaultProvidersTransform } from '../default-providers/transform.ts';
import { HTTPMethodsTransform } from '../http-methods/transform.ts';
import { Migration } from '../namespace/migration.ts';
import { NoAuthTransform } from '../no-auth/transform.ts';
import { CodemodCommand, CodemodFlags, type ICodemodSpec, USAGE_ERROR_CODE } from './command.ts';

export { CodemodFlags, USAGE_ERROR_CODE };

const NAMESPACE_USAGE = `Usage: ardor codemod namespace [paths...] [--hooks] [--write [--allow-dirty] | --check]

Moves the names removed from @venizia/ardor to what replaces them:

  isDefined, ValueUtility.isDefined                     value != null
  isString, ValueUtility.isString                       typeof value === 'string'
  isBrowser, BrowserUtility.isBrowser                   typeof window !== 'undefined'
  toDataUrl, FileUtility (save, toDataUrl)              BrowserFile (save, toDataURL)
  getRuntimeConfig                                      RuntimeConfig.get
  createAppDispatch, createAppSelectors                 DispatchHook.create, SelectorHook.create
  resolveApplicationProviders                           ApplicationProvider.resolve
  hasPendingFeatureMessages, loadFeatureMessages        Feature.hasPendingMessages, Feature.loadMessages
  SelectorHooks, DispatchHooks, ApplicationProviders    SelectorHook, DispatchHook, ApplicationProvider
  Features, StorageCodecs                               Feature, StorageCodec
  BrowserFile.toDataUrl                                 BrowserFile.toDataURL
  new DefaultNetworkRequestService({ baseUrl })         baseURL (also super() and this. in a subclass of the file)
  NumberIdType, StringIdType, NullableType              number, string, undefined | null | void
  BaseHelper, LogLevels, ILogger, TLogLevel             the same names from @venizia/ignis-helpers/core
  Logger.getInstance({ scope }), new Logger({ scope })  LoggerFactory.getLogger([scope]) (enableDebug is dropped, with a note)
  Logger (a type)                                       ILogger
  ISendResponse                                         INetworkResponse
  IAuthUser                                             IStoredAuthUser
  IArdorArtifactIndex                                   IArtifactIndex
  IApplication                                          IArdorApplicationProps
  IReactAdminDataProvider, IReactAdminAuthProvider      TReactAdminDataProvider, TReactAdminAuthProvider
  ValueOf, ValueOrPromise                               TValueOf, TValueOrPromise
  HttpDataSource, HttpRepository, HttpReadShapes,       HTTPDataSource, HTTPRepository, HTTPReadShapes,
  HttpExtraRequest (also from /repository)              HTTPExtraRequest (baseUrl is baseURL in super() of a subclass of the file)
  BindingKeys, ArtifactBindingKeys                      BindingKey, ArtifactBindingKey
  IHttp* and THttp* types of /repository                IHTTP* and THTTP*
  useCopyToClipboard({ resetMs }), useStoredState({ writeDelayMs }), useDebounce({ delay: 400 }), useAutosave({ interval: 2000 })
                                                        reset, writeDelay, delay, interval as { value, unit: DurationUnits.MILLISECOND }

Removed with nothing to write in their place, so only listed with their line: isNumber (also ValueUtility.isNumber; write !Number.isNaN(Number.parseFloat(String(value))) && Number.isFinite(Number(value)) after a typeof check for number or string), FileUtility.REVOKE_DELAY_MS, isObject and isValidDate (also ValueUtility.isObject and .isValidDate), isEditableTarget,
TDataCount, ISyncFC, IListFilter.offset (use skip; listed wherever a file that imports IListFilter or ListFilterBuilder reads or sets .offset), useSizer (use useElementSize), useInjectableContainer (renamed useApplicationContainer), App.DEFAULT_LOCALE, NetworkResponseReader.toError (use HTTPResponseReader.toApplicationError), HeaderConstants (use HTTP.Headers), NetworkHeaders (use HTTPHeader), Authentication (use App.TOKEN_TYPE), AuthRecovery (renamed AuthRecoveryHelper),
the enableDebug prop of ArdorApplication (pass logger instead), and a Logger use with no one-line form.

It rewrites a name imported from @venizia/ardor, @venizia/ardor-kernel, @venizia/ardor-react or
@venizia/ardor-admin, its uses, and the import. It reads syntax only: a name the file also declares
itself, a re-export by name and a class name already taken are listed with their line and left for you.

  --hooks    also move a hook imported from @venizia/ardor to the Ardor namespace (useRepository()
             becomes Ardor.useRepository()). A hook imported from @venizia/ardor-react or
             @venizia/ardor-admin is never touched: those packages cannot import Ardor.
  --write    write the changed files (without it, nothing is written)
  --allow-dirty  with --write, also write a file that has local changes, such as one another codemod
             just changed (devz codemod namespace-functions --write leaves the tree dirty)
  --check    dry run that exits 1 when anything would change or is left (for CI)
  --help     print this text and exit

--write is all or nothing: it reads and rewrites every file in memory first, and writes only if every
file went through. A file that cannot be parsed or rewritten is listed as "failed" with its path, the
run exits 1 and nothing is written. A file that is not valid UTF-8 and would change is a failure too:
it is left alone rather than damaged. Outside a git repository nothing can undo a write, so --write
refuses unless you give --allow-dirty.

With no flag it lists what would change and writes nothing. Inside a git repository it reads the
files git knows (tracked, or untracked and not ignored), and --write refuses a file with local
changes (changed, staged or untracked), so git can undo the codemod: the file is listed as "refused"
with its path, the summary counts it and the run exits 1. Commit or stash it and run again, or run
again with --allow-dirty to write it anyway (it keeps the other codemod's edits). To run two codemods
one after the other in a dirty tree, give this one --write --allow-dirty.
Run your formatter afterwards: the new names are appended to the import they join.`;

const BUILD_INFO_OPTIONS_USAGE = `Usage: ardor codemod build-info-options [paths...] [--write [--allow-dirty] | --check]

Deletes onUnresolved and frameworkScope from the options of buildInfoFile({ ... }) imported from
@venizia/ardor/vite, which no longer reads them: a build always goes on without a commit (it is
recorded as unspecified), and frameworks lists the @venizia/ packages. Options that are not a plain
object literal are listed with their line and left for you.

With no flag it lists what would change and writes nothing. Inside a git repository it reads the
files git knows, and --write refuses a file with local changes unless you give --allow-dirty.
Run your formatter afterwards.`;

const AUTH_OPTIONS_USAGE = `Usage: ardor codemod auth-options [paths...] [--write [--allow-dirty] | --check]

Adds use: true to the auth provider options of an app with sign-in, which 0.4.8 needs to turn
sign-in on. It rewrites the object literal of

  <x>.bind({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }).toValue({ ... })
  a method decorated @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) whose body returns { ... }

to start with use: true. The key may also be the string '@app/application/options/auth', and
CoreBindings may be imported under another name. A literal that already has use (true or false) is
left as it is. Options that are not a plain object literal (a variable, a call, only a spread) are
listed with their line and left for you, and so is a type that no longer fits the options: a return
type, as or satisfies naming IAuthProviderOptions (it has no use). An app with no sign-in binds no
options and needs nothing.

  --write    write the changed files (without it, nothing is written)
  --allow-dirty  with --write, also write a file that has local changes, such as one another codemod
             just changed
  --check    dry run that exits 1 when anything would change or is left (for CI)
  --help     print this text and exit

Like every codemod it reads the files git knows (tracked, or untracked and not ignored) and --write
refuses a file with local changes, so git can undo it. --write is all or nothing. Run your formatter
afterwards.`;

const BASE_APPLICATION_USAGE = `Usage: ardor codemod base-application-import [paths...] [--write [--allow-dirty] | --check]

Moves BaseArdorApplication from @venizia/ardor-kernel to @venizia/ardor-admin: the import and the
re-export (export { BaseArdorApplication } from ...), with type modifiers and aliases kept. An import
that names other members is split, and the new line joins an import of @venizia/ardor-admin that
the file already has. An import from @venizia/ardor is correct already and is left.

Listed with their line and left for you: a namespace import of the kernel that reads
BaseArdorApplication. An export * from the kernel is printed as a note and never fails --check.
A package that depends only on the kernel
should extend AbstractArdorApplication instead of importing this class.

  --write    write the changed files (without it, nothing is written)
  --allow-dirty  with --write, also write a file that has local changes, such as one another codemod
             just changed
  --check    dry run that exits 1 when anything would change or is left (for CI)
  --help     print this text and exit

Like every codemod it reads the files git knows (tracked, or untracked and not ignored) and --write
refuses a file with local changes, so git can undo it. --write is all or nothing. Run your formatter
afterwards.`;

const DEFAULT_PROVIDERS_USAGE = `Usage: ardor codemod default-providers [paths...] [--check]

Lists, and never changes, every place that wires a default provider by hand: a @provide
method that returns <expr>.instantiate(X).value(<expr>) for a default provider class
(DefaultRestDataProvider, DefaultAuthProvider, DefaultI18nProvider, DefaultAuthService) or under one
of the keys DEFAULT_REST_DATA_PROVIDER, DEFAULT_AUTH_PROVIDER, DEFAULT_I18N_PROVIDER and
DEFAULT_AUTH_SERVICE. Each line is

  path:line  the pattern  what to do

Delete the method for a default provider: 0.4.8 binds it. Replace it by a bindContext() line,
.toProvider(X), for any other class. This codemod is done by hand: --write is a usage error.

  --check    exits 1 when it finds a place (for CI); without it the exit code is 0
  --help     print this text and exit`;

const NO_AUTH_USAGE = `Usage: ardor codemod no-auth [paths...] [--write [--allow-dirty] | --check]

Moves the options noAuthPaths and noAuthPathRegex into noAuth: { paths, regex }. In a file that
imports from ARDOR it rewrites an object literal that holds them as plain values:

  { url, noAuthPaths: ['/auth/sign-in'] }  ->  { url, noAuth: { paths: ['/auth/sign-in'] } }

Listed with their line and left for you: a literal that has a spread or noAuth, that is spread or
Object.assigned into another object, that is typed INoAuthOptions, or that has a comment, a getter,
a method or a computed name in what would move; every literal when the file makes a noAuth elsewhere
(a literal, an assignment, a class field or a constructor parameter property); a literal with one
option when another literal of the file holds the other one; reads (options.noAuthPaths),
destructurings, type and class members; and a file that imports nothing from ARDOR.

A rewritten literal is printed as a note unless it goes straight to its consumer. Check every place
that merges two options objects, in any file: a spread keeps only the last noAuth, the request then
carries the token and nothing throws. The protected members of a DefaultNetworkRequestService
subclass (this.noAuthPaths) keep their names. A provider or network service given a removed option
throws.

  --write    write the changed files (without it, nothing is written)
  --allow-dirty  with --write, also write a file that has local changes, such as one another codemod
             just changed
  --check    dry run that exits 1 when anything would change or is left (for CI)
  --help     print this text and exit

Like every codemod it reads the files git knows (tracked, or untracked and not ignored) and --write
refuses a file with local changes, so git can undo it. --write is all or nothing. Run your formatter
afterwards.`;

const HTTP_METHODS_USAGE = `Usage: ardor codemod http-methods [paths...] [--write [--allow-dirty] | --check]

Moves RequestMethods and TRequestMethod of the ARDOR packages to HTTP.Methods and THTTPMethod of
@venizia/ignis-helpers/common. Add @venizia/ignis-helpers to the dependencies of a package that
does not list it.

The old values are uppercase and HTTP.Methods is lowercase, so it rewrites a value only where ARDOR
itself sends it: the method of the params of a data provider's send, of a network service's
doRequest argument, and of a literal declared as ISendParams (a type annotation or satisfies). It
reads syntax, so a receiver is ARDOR's only when its declared type is IDataProvider,
DefaultRestDataProvider, CountRestDataProvider or DefaultNetworkRequestService imported from ARDOR,
when it is this inside a class that extends one, or provider.getNetworkService(). In a file that
declares its own doRequest, no doRequest call is rewritten.

  provider.send({ resource, params: { method: RequestMethods.PATCH } })
    ->  provider.send({ resource, params: { method: HTTP.Methods.PATCH } })

Listed with their line and left for you, with the old import: every other use of a value (a
comparison, a case clause, a list, a computed key, another literal, a call of fetch, of
this.request or on any other receiver); isValid and values (HTTP.Methods is a plain object); a re-export; and a file that
already uses the name HTTP or THTTPMethod for something else. ARDOR hands an override of request or
doRequest the uppercase method: compare method.toLowerCase() === HTTP.Methods.GET. An override of
send, and of doRequest when your own code calls it, receives what the caller wrote.

  --write    write the changed files (without it, nothing is written)
  --allow-dirty  with --write, also write a file that has local changes, such as one another codemod
             just changed
  --check    dry run that exits 1 when anything would change or is left (for CI)
  --help     print this text and exit

Like every codemod it reads the files git knows (tracked, or untracked and not ignored) and --write
refuses a file with local changes, so git can undo it. --write is all or nothing. Run your formatter
afterwards.`;

/** `ardor codemod namespace`: the removed bare names move to the class members that replace them. */
export class NamespaceCommand {
  static readonly NAME = 'namespace';
  static readonly USAGE = NAMESPACE_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: NamespaceCommand.NAME,
    usage: NAMESPACE_USAGE,
    unit: 'use',
    extraFlags: [CodemodFlags.HOOKS],
    isDetectOnly: false,
    transform: (opts) => {
      return Migration.run(opts);
    },
  };

  /** Runs the command and returns the exit code; prints to the console. */
  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: NamespaceCommand.SPEC });
  }
}

/** `ardor codemod auth-options`: the auth provider options gain `use: true`. */
export class AuthOptionsCommand {
  static readonly NAME = 'auth-options';
  static readonly USAGE = AUTH_OPTIONS_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: AuthOptionsCommand.NAME,
    usage: AUTH_OPTIONS_USAGE,
    unit: 'binding',
    extraFlags: [],
    isDetectOnly: false,
    transform: (opts) => {
      return AuthOptionsTransform.run(opts);
    },
  };

  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: AuthOptionsCommand.SPEC });
  }
}

/** `ardor codemod build-info-options`: `onUnresolved` and `frameworkScope` leave the `buildInfoFile` options. */
export class BuildInfoOptionsCommand {
  static readonly NAME = 'build-info-options';
  static readonly USAGE = BUILD_INFO_OPTIONS_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: BuildInfoOptionsCommand.NAME,
    usage: BUILD_INFO_OPTIONS_USAGE,
    unit: 'option',
    extraFlags: [],
    isDetectOnly: false,
    transform: (opts) => {
      return BuildInfoOptionsTransform.run(opts);
    },
  };

  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: BuildInfoOptionsCommand.SPEC });
  }
}

/** `ardor codemod base-application-import`: `BaseArdorApplication` is imported from the admin package. */
export class BaseApplicationImportCommand {
  static readonly NAME = 'base-application-import';
  static readonly USAGE = BASE_APPLICATION_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: BaseApplicationImportCommand.NAME,
    usage: BASE_APPLICATION_USAGE,
    unit: 'import',
    extraFlags: [],
    isDetectOnly: false,
    transform: (opts) => {
      return BaseApplicationTransform.run(opts);
    },
  };

  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: BaseApplicationImportCommand.SPEC });
  }
}

/** `ardor codemod no-auth`: the two no-auth options move into `noAuth`. */
export class NoAuthCommand {
  static readonly NAME = 'no-auth';
  static readonly USAGE = NO_AUTH_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: NoAuthCommand.NAME,
    usage: NO_AUTH_USAGE,
    unit: 'literal',
    extraFlags: [],
    isDetectOnly: false,
    transform: (opts) => {
      return NoAuthTransform.run(opts);
    },
  };

  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: NoAuthCommand.SPEC });
  }
}

/** `ardor codemod http-methods`: `RequestMethods` becomes IGNIS's `HTTP.Methods`. */
export class HTTPMethodsCommand {
  static readonly NAME = 'http-methods';
  static readonly USAGE = HTTP_METHODS_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: HTTPMethodsCommand.NAME,
    usage: HTTP_METHODS_USAGE,
    unit: 'use',
    extraFlags: [],
    isDetectOnly: false,
    transform: (opts) => {
      return HTTPMethodsTransform.run(opts);
    },
  };

  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: HTTPMethodsCommand.SPEC });
  }
}

/** `ardor codemod default-providers`: lists the hand-wired default providers; it never writes. */
export class DefaultProvidersCommand {
  static readonly NAME = 'default-providers';
  static readonly USAGE = DEFAULT_PROVIDERS_USAGE;
  static readonly SPEC: ICodemodSpec = {
    name: DefaultProvidersCommand.NAME,
    usage: DEFAULT_PROVIDERS_USAGE,
    unit: 'place',
    extraFlags: [],
    isDetectOnly: true,
    transform: (opts) => {
      return DefaultProvidersTransform.run(opts);
    },
  };

  static run(opts: { root: string; args: string[] }): Promise<number> {
    return CodemodCommand.run({ ...opts, spec: DefaultProvidersCommand.SPEC });
  }
}
