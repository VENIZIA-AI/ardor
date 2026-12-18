// The public surface: the feature type and its statics. `FeatureMessagesHelper` stays internal to the
// admin package.
export {
  Feature,
  type IMenuEntry,
  type IRouteAccess,
  type TArdorRoute,
  type TFeature,
  type TFeatureMessages,
} from './registry.ts';
export * from './use-features.ts';
export * from './use-menu-entries.ts';
