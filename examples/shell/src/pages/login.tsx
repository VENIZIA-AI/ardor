import { type FormEvent, useState } from 'react';

import { useTranslate } from '@venizia/ardor';
import { useLogin } from 'ra-core';

export const LoginPage = () => {
  const login = useLogin();
  const translate = useTranslate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isFailed, setIsFailed] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setIsFailed(false);
    login({ username, password }).catch(() => {
      return setIsFailed(true);
    });
  };

  return (
    <form onSubmit={submit}>
      <h1>{translate('shell.signIn')}</h1>
      {isFailed ? <p role="alert">{translate('ra.auth.sign_in_error')}</p> : null}
      <label>
        {translate('ra.auth.username')}{' '}
        <input
          name="username"
          value={username}
          onChange={(event) => {
            return setUsername(event.target.value);
          }}
        />
      </label>
      <label>
        {translate('ra.auth.password')}{' '}
        <input
          name="password"
          type="password"
          value={password}
          onChange={(event) => {
            return setPassword(event.target.value);
          }}
        />
      </label>
      <button type="submit">{translate('shell.signIn')}</button>
    </form>
  );
};
