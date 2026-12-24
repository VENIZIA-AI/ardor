---
title: Add Sign-In
description: Add authentication to an ARDOR admin against an IGNIS API with DefaultAuthProvider, in five steps.
---

# Add Sign-In

Enable sign-in in five steps: bind options, verify the API response shape, add a login page, map roles, and configure token refresh.

## 1. Bind the options

`BaseArdorApplication` binds `DefaultAuthProvider` and `DefaultAuthService`. Bind only their options: set `use: true` and list the sign-in route in `noAuth.paths` so it is sent without a token.

```ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import {
  BaseArdorApplication,
  configuration,
  CoreBindings,
  type IApplicationInfo,
  type IRestDataProviderOptions,
  provide,
  type TArtifactIndexInput,
  type TAuthProviderOptions,
} from '@venizia/ardor';

@configuration()
export class AuthConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: '/api', noAuth: { paths: ['/auth/sign-in'] } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: true, paths: { afterLogin: '/dashboard' } };
  }
}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'A shop back office' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {}
}
```

Unbound options or `{ use: false }` leave sign-in off. See [Auth provider](../../references/auth-provider#options).

## 2. Check the API response

The default sign-in posts to `/auth/sign-in` and reads `{ userId, roles, token: { value, type } }`. For exact bodies and storage keys, see [The sign-in contract](../../references/auth-provider#the-sign-in-contract).

## 3. Write the login page

```tsx
import { useState, type FormEvent } from 'react';
import { useLogin, useNotify } from 'ra-core';

export const LoginPage = () => {
  const login = useLogin();
  const notify = useNotify();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login({ username, password }).catch(() => {
      notify('ra.auth.sign_in_error', { type: 'error' });
    });
  };

  return (
    <form onSubmit={submit}>
      <h1>Sign in</h1>
      <label>
        Username{' '}
        <input
          value={username}
          onChange={(e) => {
            return setUsername(e.target.value);
          }}
        />
      </label>
      <label>
        Password{' '}
        <input
          type="password"
          value={password}
          onChange={(e) => {
            return setPassword(e.target.value);
          }}
        />
      </label>
      <button type="submit">Sign in</button>
    </form>
  );
};
```

Pass `LoginPage` as `loginPage` on `ArdorApplication` ([Quickstart](../get-started/5-minute-quickstart)). Unauthenticated visitors are redirected to `/login`. Call `useLogout` from `ra-core` to sign out; `checkError` handles `401` and `403` responses ([`checkError`](../../references/auth-provider#checkerror-params)).

## 4. Give roles a meaning

Bind `RolePermissionProvider` (or a custom provider) to map stored role names to permissions ([Permission provider](../../references/permission)). Frontend permission checks only show or hide UI; the backend must authorize every request.

## 5. Recover from an expired token

Set `authRecovery: { refreshTokenPath: '/auth/token/refresh' }` in `REST_DATA_PROVIDER_OPTIONS`. On a 401, the network service refreshes once and retries ([Auth recovery](../../best-practices/auth-recovery#the-default-refresh)).

## Another sign-in body

To send a different request body (such as email sign-in), subclass `DefaultAuthProvider`, override `buildSignInBody` and `resolveUsername`, and rebind it in `bindContext()`. List the sign-in route in `paths.signIn` and `noAuth.paths`.

```ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BindingScopes } from '@venizia/ignis-inversion';
import {
  BaseArdorApplication,
  CoreBindings,
  DefaultAuthProvider,
  type IApplicationInfo,
  type ILoginParams,
  type TArtifactIndexInput,
} from '@venizia/ardor';

export class EmailAuthProvider extends DefaultAuthProvider {
  protected override buildSignInBody(opts: { params: ILoginParams }) {
    return {
      identifier: { scheme: 'email', value: opts.params.email },
      credential: { scheme: 'basic', value: opts.params.password },
    };
  }

  protected override resolveUsername(opts: { params: ILoginParams }): string {
    const { email } = opts.params;

    return typeof email === 'string' ? email : '';
  }
}

// Not shown: AUTH_PROVIDER_OPTIONS with use: true and REST_DATA_PROVIDER_OPTIONS from step 1.
export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'A shop back office' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER })
      .toProvider(EmailAuthProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

Return `opts.params` from `buildSignInBody` to post the login form unchanged. See [Overridable hooks](../../references/auth-provider#overridable-hooks) or [An application with no sign-in](../../references/auth-provider#an-application-with-no-sign-in).

## Related

- [Auth provider](../../references/auth-provider)
- [Permission provider](../../references/permission)
- [Auth recovery](../../best-practices/auth-recovery)
