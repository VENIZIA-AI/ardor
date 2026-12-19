---
title: Add Sign-In
description: Add authentication to an ARDOR admin against an IGNIS API with DefaultAuthProvider, in five steps.
---

# Add Sign-In

Five steps turn sign-in on: bind the options, check what the API returns, write a login page, give roles their meaning, and handle an expired token. Each step is the smallest code that works and links to the page that owns the details.

## 1. Bind the options

`BaseArdorApplication` binds `DefaultAuthProvider` and `DefaultAuthService` itself, so you bind options only: `use: true` turns sign-in on, and the sign-in route goes in `noAuth.paths` so that request travels without a token.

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

Without `use: true`, or with `{ use: false }`, the app has no sign-in. The options are in [Auth provider](../../references/auth-provider#options), and the container keys are in [Binding keys](../../best-practices/binding-keys).

## 2. Check what the API returns

The default sign-in posts to `/auth/sign-in` the body of the IGNIS authentication protocol, and reads `{ userId, roles, token: { value, type } }` back. If your API does the same, there is nothing to write. The exact bodies, the bare-JWT shape and what is stored are in [The sign-in contract](../../references/auth-provider#the-sign-in-contract).

## 3. Write the login page

The login page submits credentials with `useLogin` from `ra-core`:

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

Pass `LoginPage` to the `loginPage` prop of `ArdorApplication` ([Quickstart](../get-started/5-minute-quickstart)). A visitor with no stored token who opens a protected page is sent to `/login`. To log out, call `useLogout` from `ra-core`. What `logout` clears, and what a 401 or a 403 does, is in [Auth provider](../../references/auth-provider#checkerror-params).

## 4. Give roles a meaning

The roles of the signed-in user are the names `login` stored. To decide what each role may see or do, bind a permission provider: `RolePermissionProvider` for a table of roles, or a class of your own. [Permission provider](../../references/permission) has the setup, and [Features](../../references/features#public-pages-and-pages-outside-the-layout) says who can open a custom route. The interface only shows or hides: the backend must check every request.

## 5. Recover from an expired token

When a request returns 401, the network service refreshes the token once and retries. Set `authRecovery: { refreshTokenPath: '/auth/token/refresh' }` in the REST options, and the default `refreshToken()` posts to that path and saves the new token. A subclass is needed only for a refresh the default does not cover. See [Auth recovery](../../best-practices/auth-recovery#the-default-refresh).

## Another sign-in body

An API that signs in with an email sends another body. Subclass `DefaultAuthProvider`, override `buildSignInBody` and `resolveUsername`, and bind the subclass in place of the default in `bindContext()`. Add the route to `paths.signIn` and to `noAuth.paths`:

```ts
import { BindingScopes } from '@venizia/ignis-inversion';
import {
  BaseArdorApplication,
  CoreBindings,
  DefaultAuthProvider,
  type IApplicationInfo,
  type ILoginParams,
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

// Not shown: AUTH_PROVIDER_OPTIONS with use: true and the REST options of step 1, which start() needs.
export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'A shop back office' };
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER })
      .toProvider(EmailAuthProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

The subclass keeps the constructor of `DefaultAuthProvider`, so the container supplies its dependencies. To post the login form unchanged, return `opts.params` from `buildSignInBody`. Every hook you can override is in [Overridable hooks](../../references/auth-provider#overridable-hooks).

An app with no sign-in at all binds `{ use: false }` and is described in [An application with no sign-in](../../references/auth-provider#an-application-with-no-sign-in).

## Related

- [Auth provider](../../references/auth-provider): the contract, the hooks and the session life
- [Permission provider](../../references/permission): role tables and your own checks
- [Auth recovery](../../best-practices/auth-recovery): refresh on a 401
