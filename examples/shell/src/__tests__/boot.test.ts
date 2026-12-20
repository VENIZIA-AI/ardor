import 'reflect-metadata';

import { Application } from '#src/application';
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';
import { describe, test } from 'bun:test';

describe('Application', () => {
  test('boots with both features, every binding and the messages of both locales', async () => {
    await assertArdorApplicationBoots(() => {
      return new Application();
    });
  });
});
