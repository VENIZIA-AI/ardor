import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';

import { IPCBindingKeys } from '@venizia/ardor';

import { Application } from '#src/application';

// The channel itself, the token and the theme broadcast are checked in Chrome by `make e2e-foreign`.
describe('the host application', () => {
  test('starts and binds the channel server its controllers answer on', async () => {
    const application = new Application();

    await application.start();

    expect(application.get({ key: IPCBindingKeys.SERVER })).toBeDefined();
  });
});
