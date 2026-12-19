import 'reflect-metadata';

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@testing-library/react';

import { blockNetwork, renderShell, startShell } from './shell';

describe('the sign-in page', () => {
  let restoreNetwork = () => {};

  beforeEach(() => {
    restoreNetwork = blockNetwork();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    restoreNetwork();
  });

  test('a sign-in that fails shows the error on the page', async () => {
    const application = await startShell();
    await renderShell({ application, path: '/login' });

    const result = await screen.findByLabelText(/Username/);
    fireEvent.change(result, { target: { value: 'ada' } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Authentication failed, please retry');
  });
});
