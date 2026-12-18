import { describe, expect, test } from 'bun:test';

import { ArtifactApplication, BaseComponent, BaseProvider, BaseService } from '#src/index';
import { ArtifactApplication as IgnisArtifactApplication } from '@venizia/ignis-kernel/application';
import { BaseComponent as IgnisBaseComponent } from '@venizia/ignis-kernel/component';
import { BaseProvider as IgnisBaseProvider } from '@venizia/ignis-kernel/provider';
import { BaseService as IgnisBaseService } from '@venizia/ignis-kernel/service';

describe('ARDOR bases are the IGNIS bases', () => {
  test('BaseComponent is IGNIS BaseComponent', () => {
    expect(BaseComponent).toBe(IgnisBaseComponent);
  });

  test('BaseProvider is IGNIS BaseProvider', () => {
    expect(BaseProvider).toBe(IgnisBaseProvider);
  });

  test('BaseService is IGNIS BaseService', () => {
    expect(BaseService).toBe(IgnisBaseService);
  });

  test('ArtifactApplication is IGNIS ArtifactApplication', () => {
    expect(ArtifactApplication).toBe(IgnisArtifactApplication);
  });
});
