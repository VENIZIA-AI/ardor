import { Execution } from '@venizia/ignis-helpers/core';
import { type Container, getError, inject } from '@venizia/ignis-inversion';
import { removeDoubleSlashes } from 'ra-core';

import {
  BaseProvider,
  BrowserStorage,
  CoreBindings,
  type DefaultAuthService,
  type IAuthProviderOptions,
  type TAuthProviderOptions,
  type IAuthTokenRecord,
  type IStoredAuthUser,
  type ISignInSession,
  type IPermissionProvider,
  StorageAreas,
} from '@venizia/ardor-kernel';
import type { IAuthProvider, IAuthRejection, IDataProvider } from '@/common';
import { AuthSessionUtility } from '@/utilities/auth-session';
import { ReactAdminAuthFactory } from '@/utilities/react-admin-auth';
import { SignInUtility } from '@/utilities/sign-in';
import { type ILoginParams, SessionClearReasons, type TSessionClearReason } from './auth-types';
import { WireMethods } from '@/utilities/wire-methods';

export { type ILoginParams, SessionClearReasons, type TSessionClearReason } from './auth-types';

/**
 * The options hold data (`paths`); behaviour is in the protected hooks around `login` and the page
 * paths, each taking one `opts` object, which a subclass overrides.
 *
 * The session hooks `onSessionStarted` and `onSessionCleared` are for what lives next to the session
 * (a socket, a per-user cache). Each fires once per change of the session this provider sees, and a
 * hook that throws, or does not settle in `sessionHookTimeout`, is logged and does not stop the call
 * that fired it. A hook does not call this provider's methods: they wait behind it. Build one provider
 * per auth service: a second one listening to the same service calls every hook again.
 *
 * @example
 * ```ts
 * import { BindingScopes } from '@venizia/ignis-inversion';
 * import { BaseArdorApplication, CoreBindings, DefaultAuthProvider, type IApplicationInfo } from '@venizia/ardor';
 *
 * class AppAuthProvider extends DefaultAuthProvider {
 *   protected override get afterLoginPath() {
 *     return '/products';
 *   }
 * }
 *
 * export class Application extends BaseArdorApplication {
 *   getAppInfo(): IApplicationInfo {
 *     return { name: 'shop', version: '1.0.0', description: 'The shop admin' };
 *   }
 *
 *   bindContext(): void {
 *     this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api', noAuth: { paths: ['/auth/sign-in'] } });
 *     // Sign-in is off unless the options say use: true.
 *     this.bind({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }).toValue({ use: true });
 *     this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }).toProvider(AppAuthProvider).setScope(BindingScopes.SINGLETON);
 *   }
 * }
 * ```
 */
export class DefaultAuthProvider extends BaseProvider<IAuthProvider> {
  /** The longest delay a timer takes. IGNIS's `Execution` holds the same limit and does not export it. */
  private static readonly MAX_TIMER_MS = 2_147_483_647;

  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    protected restDataProvider: IDataProvider,
    @inject({ key: CoreBindings.AUTH_PROVIDER_OPTIONS, isOptional: true })
    protected authProviderOptions: TAuthProviderOptions = { use: false },
    @inject({ key: CoreBindings.DEFAULT_AUTH_SERVICE })
    protected authService: DefaultAuthService,
    @inject({ key: CoreBindings.PERMISSION_PROVIDER, isOptional: true })
    protected permissionProvider?: IPermissionProvider,
  ) {
    super({ scope: DefaultAuthProvider.name });

    this.stopSync = this.authService.subscribe({
      listener: ({ isExternal }) => this.syncSession({ isExternal }),
    });
  }

  /** Stops listening to the auth service. Call it when you discard a provider that you built yourself. */
  dispose(): void {
    this.stopSync();
  }

  private readonly stopSync: () => void;

  /** The session last announced to `onSessionStarted`: `undefined` when none is, or after it was cleared. */
  private announcedSession?: string;

  /** The user of `announcedSession`. */
  private announcedUserId?: string;

  /** The reason of the `cleanUp` this provider is running, for the listener of the service. */
  private clearing?: TSessionClearReason;

  /** The hook calls run one after the other, so a slow `onSessionStarted` ends before a later `onSessionCleared`. */
  private hookQueue: Promise<void> = Promise.resolve();

  // --- Paths -----------------------------------------------------------------------------------

  /** The `paths` of the options; none when sign-in is off (`{ use: false }`). */
  protected get paths(): IAuthProviderOptions['paths'] {
    return this.authProviderOptions.use ? this.authProviderOptions.paths : undefined;
  }

  /** Where `login` posts: `paths.signIn`, else the IGNIS auth controller's route. */
  protected get signInPath(): string {
    return this.paths?.signIn ?? '/auth/sign-in';
  }

  /** Where the admin goes once `login` resolves: `paths.afterLogin`, else `/`; `false` stays on the page. */
  protected get afterLoginPath(): string | false {
    return this.paths?.afterLogin ?? '/';
  }

  /** The route of the login page, which `checkAuth` and a `401` redirect to. */
  protected get loginPagePath(): string {
    return '/login';
  }

  /** The route a `403` redirects to: react-admin's `/access-denied`, where `ArdorApplication` mounts its `accessDenied` page. */
  protected get unauthorizedPagePath(): string {
    return '/access-denied';
  }

  /** How long, in milliseconds, `login`, `logout` and the checks wait for a session hook before they log it and carry on. */
  protected get sessionHookTimeout(): number {
    return 10_000;
  }

  /**
   * What `checkAuth` rejects with when the session is not valid (`reason` is `rejected`), and the 401
   * branch of `checkError` (`unauthorized`). The default redirects to `loginPagePath`. A guest app with no
   * login page returns `{ redirectTo: false, message: false }` for `rejected` and
   * `{ logoutUser: false, message: false }` for `unauthorized`; the 401 then keeps the stored session.
   */
  protected unauthenticatedRejection(_opts: { reason: TSessionClearReason }): IAuthRejection {
    return { redirectTo: this.loginPagePath };
  }

  // --- Sign-in hooks ---------------------------------------------------------------------------

  /**
   * The body of the sign-in request: the IGNIS sign-in body, made from `params.username` and
   * `params.password`. Override it when the API wants another shape; `opts.params` as it is posts
   * the login form unchanged.
   */
  protected buildSignInBody(opts: { params: ILoginParams }): unknown {
    return {
      identifier: { scheme: 'username', value: opts.params?.username },
      credential: { scheme: 'basic', value: opts.params?.password },
    };
  }

  /**
   * Reads `{ userId, roles?, token: { value, type } }` or `{ token: '<jwt>' }` (the user id is then a
   * claim of the token: `userId`, else `sub`). No token or no user id throws: storing `undefined`
   * would pass `login` and fail every check after it.
   */
  protected readSignInSession(opts: { data: unknown }): ISignInSession {
    return SignInUtility.readSession({
      data: opts.data,
      decodeClaims: (params) => this.decodeJwtClaims(params),
      readRoleNames: (params) => this.readRoleNames(params),
    });
  }

  /** The claims of a JWT, or `undefined` for a token that is not one. The signature is not checked. */
  protected decodeJwtClaims(opts: { jwt: string }): Record<string, unknown> | undefined {
    return SignInUtility.decodeClaims({ jwt: opts.jwt, logger: this.logger });
  }

  /**
   * The role names of a list: a string is a name, and an object is named by its `identifier`, else
   * its `name` (IGNIS's role model has an `identifier`). An entry that is neither is skipped.
   */
  protected readRoleNames(opts: { roles: unknown }): Array<string> {
    return SignInUtility.readRoleNames(opts);
  }

  /** The username `login` remembers with the identity. Default: `params.username`. */
  protected resolveUsername(opts: { params: ILoginParams }): string {
    return opts.params?.username ?? '';
  }

  /**
   * Runs once the sign-in response is read and before the session is saved. A throw or a rejection
   * rejects `login` and nothing is saved: the place to refuse a user, or to hand the token to
   * another service.
   */
  protected beforeSaveSession(_opts: {
    session: ISignInSession;
    params: ILoginParams;
  }): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Saves the session where `checkAuth`, `getIdentity` and `getRoles` read it. A provider that
   * keeps the session elsewhere overrides this to do nothing; `login` still resolves.
   */
  protected saveSession(opts: { session: ISignInSession; username: string }): void {
    const { session, username } = opts;
    this.authService.saveAuth({
      token: session.token,
      userId: session.userId,
      roles: session.roles,
      username,
    });
  }

  // --- Session hooks -------------------------------------------------------------------------

  /**
   * Runs when a session starts or its token is replaced: after `login` saved it, after a `checkAuth`
   * confirmed it (the first one of a page that finds a stored session too), and whenever anything saves
   * a new token through `DefaultAuthService.saveAuth`, such as the refresh the network service makes on
   * a 401, and when another tab of the application signs in or switches user. `user` is the stored identity (`userId`, `username`,
   * `referenceId`, `provider`), or `{ userId, username }` when `saveSession` keeps nothing in the
   * store. A re-check of the same session does not call it again. It is awaited; a throw or a
   * rejection is logged and the caller carries on.
   */
  protected onSessionStarted(_opts: {
    token: IAuthTokenRecord;
    user: IStoredAuthUser;
  }): void | Promise<void> {
    return undefined;
  }

  /**
   * Runs when the session this provider announced ends, with the reason: after `logout`, after the
   * 401 branch of `checkError`, when `checkAuth` rejects (that one does not clear the store), and when
   * other code calls `cleanUp` (reason `external`, for example the network service's `onAuthFailure`).
   * It is called once for a session, and not at all for one that was never announced. A sign-out, or a
   * clear of the storage, in another tab of the application ends the session here too, with the reason
   * `external`. It is awaited; a throw or a rejection is logged and the caller carries on.
   */
  protected onSessionCleared(_opts: { reason: TSessionClearReason }): void | Promise<void> {
    return undefined;
  }

  /**
   * Calls a hook after the hooks called before it. Its failure, and a hook that has not settled after
   * `sessionHookTimeout`, are logged and never reach the caller. A hook that waits for a provider
   * method waits behind itself until that timeout.
   */
  private runSessionHook(opts: { name: string; run: () => void | Promise<void> }): Promise<void> {
    const done = this.hookQueue.then(async () => {
      try {
        const timeoutMs = this.sessionHookTimeout;
        await Execution.withTimeout({
          call: opts.run,
          timeoutMs,
          message: `did not settle in ${timeoutMs} ms`,
        });
      } catch (error) {
        this.logger.error('[%s] The hook failed, carrying on | error: %o', opts.name, error);
      }
    });
    this.hookQueue = done;

    return done;
  }

  /** Announces a session unless it is the one announced last. The claim is made before the hook is awaited. */
  private startSession(opts: {
    token: IAuthTokenRecord;
    user: IStoredAuthUser;
    isExternal?: boolean;
  }): Promise<void> {
    const session = [opts.user?.userId, opts.token.value].join('|');

    if (session === this.announcedSession) {
      return this.hookQueue;
    }

    const userId = `${opts.user?.userId}`;

    // Another user over the one announced, with no sign-out between: that session ends first, with what it stored.
    if (this.announcedUserId !== undefined && this.announcedUserId !== userId) {
      this.runClearStoredData({ isSessionOnly: opts.isExternal === true });
      this.endSession({ reason: SessionClearReasons.EXTERNAL }).catch((error: unknown) => {
        this.logger.error('[endSession] failed | error: %o', error);
      });
    }

    this.announcedSession = session;
    this.announcedUserId = userId;

    return this.runSessionHook({
      name: 'onSessionStarted',
      run: () => this.onSessionStarted(opts),
    });
  }

  /** Announces the end of the session announced last, once. A session never announced ends silently. */
  private endSession(opts: { reason: TSessionClearReason }): Promise<void> {
    if (this.announcedSession === undefined) {
      return this.hookQueue;
    }

    this.announcedSession = undefined;
    this.announcedUserId = undefined;

    return this.runSessionHook({
      name: 'onSessionCleared',
      run: () => this.onSessionCleared(opts),
    });
  }

  /**
   * Runs in `value()`, once the fields a subclass getter may read are assigned. A refused provider
   * stops listening. Without this check `Execution.withTimeout` would refuse the limit and every
   * hook would be skipped.
   */
  private assertSessionHookTimeout(): void {
    try {
      const timeoutMs = this.sessionHookTimeout;
      const max = DefaultAuthProvider.MAX_TIMER_MS;

      if (!(Number.isFinite(timeoutMs) && timeoutMs > 0 && timeoutMs <= max)) {
        throw getError({
          message: `[DefaultAuthProvider] sessionHookTimeout must be a positive number of at most ${max} | got: ${timeoutMs} | provider: ${this.constructor.name}`,
        });
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Ends the session as rejected, then rejects with `unauthenticatedRejection`. */
  private async endRejected(): Promise<never> {
    await this.endSession({ reason: SessionClearReasons.REJECTED });

    return Promise.reject(this.unauthenticatedRejection({ reason: SessionClearReasons.REJECTED }));
  }

  /** Announces or ends the session after the service saved or cleared it. */
  private syncSession(opts: { isExternal: boolean }): Promise<void> {
    if (this.authService.getAuth()?.value) {
      return this.startStoredSession({ isExternal: opts.isExternal });
    }

    this.runClearStoredData();

    return this.endSession({ reason: this.clearing ?? SessionClearReasons.EXTERNAL });
  }

  /**
   * Removes what the user who leaves took into the page. A switch made in this tab clears the stored
   * data as a sign-out does. A switch another tab made was cleared there before the new user wrote
   * anything, so this tab clears only its own `sessionStorage` (`isSessionOnly`): the `localStorage`
   * now holds the new user's data. A sweep that throws, such as an override of `clearStoredData`, is
   * logged and must not stop the session from ending.
   */
  private runClearStoredData(opts: { isSessionOnly?: boolean } = {}): void {
    try {
      if (!opts.isSessionOnly) {
        this.clearStoredData();

        return;
      }

      BrowserStorage.removeWhere({
        storage: StorageAreas.SESSION,
        prefix: this.authService.keys.prefixes.store,
      });
    } catch (error) {
      this.logger.error('[clearStoredData] failed, the session ends anyway | error: %o', error);
    }
  }

  private async clearSession(opts: { reason: TSessionClearReason }): Promise<void> {
    this.clearing = opts.reason;

    try {
      this.authService.cleanUp();
    } finally {
      this.clearing = undefined;
    }

    await this.endSession(opts);
  }

  /** Announces the session in the store, when there is one. */
  private startStoredSession(opts?: { isExternal?: boolean }): Promise<void> {
    const token = this.authService.getAuth();

    if (!token?.value) {
      return Promise.resolve();
    }

    return this.startSession({
      token,
      user: this.authService.getUser(),
      isExternal: opts?.isExternal,
    });
  }

  /**
   * Runs when the session is gone, however it ended (sign-out, a `401`, a failed refresh, other
   * code calling `cleanUp`, a sign-out in another tab of the application): removes what the user stored under the store prefix of this
   * application (`@app/store/`, or `@app/store/<id>/` with an application `id`) in `localStorage` and `sessionStorage`, so the next user does not see it. In another tab that
   * hears the session end, the data of that tab is removed too.
   * Override it to keep preferences, or put them under another prefix.
   */
  protected clearStoredData(): void {
    const prefix = this.authService.keys.prefixes.store;

    BrowserStorage.removeWhere({ storage: StorageAreas.LOCAL, prefix });
    BrowserStorage.removeWhere({ storage: StorageAreas.SESSION, prefix });
  }

  // --- react-admin's auth provider -------------------------------------------------------------

  /**
   * Posts the sign-in body to `signInPath`, stores the session and resolves `{ ...response,
   * redirectTo }`, where `redirectTo` is `afterLoginPath` (`false` when it is `false`). Rejects when the request fails, when the
   * response carries no token or user id, or when `beforeSaveSession` throws; no session is stored
   * then. Typed `Promise<unknown>` so that a subclass override of `login` keeps compiling.
   */
  async login(params: ILoginParams): Promise<unknown> {
    const response = await this.restDataProvider.send({
      resource: this.signInPath,
      params: {
        method: WireMethods.POST,
        payload: { data: this.buildSignInBody({ params }) },
      },
    });

    const session = this.readSignInSession({ data: response.data });

    // Before anything is saved, so a throw here leaves no session behind.
    await this.beforeSaveSession({ session, params });
    const username = this.resolveUsername({ params });
    this.saveSession({ session, username });

    // The store when it holds this session; else what the response said, for a `saveSession` that keeps it elsewhere.
    const stored = this.authService.getAuth();
    await this.startSession(
      stored?.value === session.token.value
        ? { token: stored, user: this.authService.getUser() }
        : { token: session.token, user: { userId: session.userId, username } },
    );

    const afterLogin = this.afterLoginPath;

    return {
      ...response,
      redirectTo: afterLogin === false ? false : removeDoubleSlashes(`/${afterLogin}`),
    };
  }

  /** Clears the session and resolves. */
  async logout(_params?: unknown): Promise<void> {
    await this.clearSession({ reason: SessionClearReasons.LOGOUT });
  }

  /**
   * Resolves when a token is stored and, if `paths.checkAuth` is set, the server answers with data.
   * Otherwise it ends the session (reason `rejected`) and rejects with `unauthenticatedRejection`;
   * it rejects with the request's error when the check request fails.
   */
  async checkAuth(_params?: unknown) {
    const token = this.authService.getAuth();

    // Another tab is switching users and has not finished writing: nobody is signed out, and its last write starts the session.
    if (!token?.value && this.authService.isSwitching()) {
      return Promise.resolve();
    }

    if (!token?.value) {
      return this.endRejected();
    }

    const checkAuthPath = this.paths?.checkAuth;

    if (!checkAuthPath) {
      await this.startStoredSession();

      return Promise.resolve();
    }

    const checked = this.announcedSession;
    const { response, isStale } = await AuthSessionUtility.askCheckAuth({
      dataProvider: this.restDataProvider,
      resource: checkAuthPath,
    });

    // The user who asked is gone: the answer says nothing about the session signed in now, which decides.
    if (isStale) {
      if (this.authService.getAuth()?.value || this.authService.isSwitching()) {
        return Promise.resolve();
      }

      return this.endRejected();
    }

    if (!response?.data) {
      // The answer belongs to the session announced before the request.
      if (this.announcedSession === checked) {
        await this.endSession({ reason: SessionClearReasons.REJECTED });
      }

      return Promise.reject(
        this.unauthenticatedRejection({ reason: SessionClearReasons.REJECTED }),
      );
    }

    await this.startStoredSession();

    return Promise.resolve();
  }

  /**
   * Resolves for every error but 401 and 403. A 401 clears the session (unless
   * `unauthenticatedRejection` says `logoutUser: false`) and rejects with that rejection; a 403
   * rejects with `{ redirectTo: unauthorizedPagePath, logoutUser: false }`. A 401 that answers a
   * request sent by a session that has ended since (the network service marks it with
   * `SESSION_CHANGED_CODE`) resolves and leaves the signed-in session alone.
   */
  async checkError(error: unknown) {
    const status = AuthSessionUtility.readStatus({ error });

    if (AuthSessionUtility.isSessionChanged({ error })) {
      return Promise.resolve();
    }

    if (status === 401) {
      const rejection = this.unauthenticatedRejection({ reason: SessionClearReasons.UNAUTHORIZED });

      if (rejection.logoutUser !== false) {
        await this.clearSession({ reason: SessionClearReasons.UNAUTHORIZED });
      }

      return Promise.reject(rejection);
    }

    if (status === 403) {
      return Promise.reject({
        redirectTo: this.unauthorizedPagePath,
        logoutUser: false,
      });
    }

    return Promise.resolve();
  }

  /** Resolves the stored user, with `id` set to its `userId` as react-admin's `UserIdentity` needs; rejects when there is no `userId`. */
  getIdentity(_params?: unknown) {
    const user = this.authService.getUser();
    const { userId } = user;

    if (!userId) {
      return Promise.reject({ message: '[getIdentity] No userId to get user identity!' });
    }

    return Promise.resolve({ ...user, id: userId });
  }

  /** Resolves with nothing; the roles come from `getRoles`. */
  getPermissions(_params?: unknown) {
    return Promise.resolve();
  }

  /**
   * Resolves the roles of the stored session. They are read from browser storage, which the user can
   * edit: use them to show or hide interface only, and let the backend check every permission.
   */
  getRoles(_params?: unknown) {
    return Promise.resolve(this.authService.getRoles());
  }

  /**
   * Refreshes the session through the network service's `refresh`, the one place a refresh is made:
   * `true` when it was refreshed, `false` when the service has no refresh to make. The `401`
   * recovery calls the same method, so one burst of 401s and this call share one refresh.
   *
   * @example
   * ```tsx
   * import { useRefreshToken } from '@venizia/ardor';
   *
   * // The data provider options name the refresh endpoint:
   * // { url: '/api', authRecovery: { refreshTokenPath: '/auth/refresh-token' } }
   * export const RefreshButton = () => {
   *   const refreshToken = useRefreshToken();
   *
   *   return <button onClick={() => refreshToken()}>Refresh</button>;
   * };
   * ```
   */
  async refreshToken(): Promise<boolean> {
    const isRefreshed = await this.restDataProvider.getNetworkService().refresh();

    if (isRefreshed) {
      await this.startStoredSession();
    }

    return isRefreshed;
  }

  /** Throws, naming it, for a `sessionHookTimeout` that is not a positive number a timer takes. */
  override value(container: Container): IAuthProvider {
    this.assertSessionHookTimeout();

    return ReactAdminAuthFactory.build({
      container,
      provider: this,
      authService: this.authService,
      permissionProvider: this.permissionProvider,
    });
  }
}
