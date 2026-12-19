import 'reflect-metadata';

import AutoArtifacts from '@venizia/ignis-boot/auto';

import {
  BaseArdorApplication,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';

// The decorated classes live in their own files: the build lists every one under src/ in `AutoArtifacts`.
export class FramedAdminApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'framed-admin', version: '0.0.0', description: 'An ARDOR admin app in a frame' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {}
}
