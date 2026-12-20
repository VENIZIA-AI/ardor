import 'reflect-metadata';

import { catalogFeature } from '@shell-example/catalog';
import { ordersFeature } from '@shell-example/orders';
import {
  BaseArdorApplication,
  CoreBindings,
  type IApplicationInfo,
  type IFeatureBase,
  RolePermissionProvider,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BindingScopes } from '@venizia/ignis-inversion';

export class Application extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shell', version: '0.0.0', description: 'ARDOR shell with feature packages' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  override features(): Array<IFeatureBase> {
    return [ordersFeature, catalogFeature];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.PERMISSION_PROVIDER })
      .toClass(RolePermissionProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
