import 'reflect-metadata';

import { Application } from '#src/application';
import { IPCBindingKeys } from '@venizia/ardor';
import { describe, expect, test } from 'bun:test';

// The routes, the channel and the remount are checked in Chrome by `make e2e-same-build`.
describe('the shell application', () => {
  test('starts and binds the channel server its controllers answer on', async () => {
    const application = new Application();

    await application.start();

    expect(application.get({ key: IPCBindingKeys.SERVER })).toBeDefined();
  });
});
