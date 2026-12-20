import { type FormEvent, useState } from 'react';

import { useLogin, useNotify } from 'ra-core';

export const LoginPage = () => {
  const login = useLogin();
  const notify = useNotify();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login({ username, password }).catch(() => {
      return notify('ra.auth.sign_in_error', { type: 'error' });
    });
  };

  return (
    <form onSubmit={submit}>
      <h1>Sign in</h1>
      <label>
        Username{' '}
        <input
          name="username"
          value={username}
          onChange={(event) => {
            return setUsername(event.target.value);
          }}
        />
      </label>
      <label>
        Password{' '}
        <input
          name="password"
          type="password"
          value={password}
          onChange={(event) => {
            return setPassword(event.target.value);
          }}
        />
      </label>
      <button type="submit">Sign in</button>
    </form>
  );
};
