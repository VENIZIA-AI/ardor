import 'reflect-metadata';

import { Application } from '#src/application';
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';
import { describe, test } from 'bun:test';

describe('Application', () => {
  test('boots, with every binding and the messages of its locales', async () => {
    await assertArdorApplicationBoots(() => {
      return new Application();
    });
  });
});
