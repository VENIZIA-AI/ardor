// The public surface: the feature type and its statics. `FeatureMessagesHelper` stays internal to the
// admin package.
export {
  Features,
  type IMenuEntry,
  type IRouteAccess,
  type TArdorRoute,
  type TFeature,
  type TFeatureMessages,
} from './registry';
export * from './use-features';
export * from './use-menu-entries';
