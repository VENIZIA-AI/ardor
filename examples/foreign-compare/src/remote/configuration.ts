import { configuration, CoreBindings, englishMessages, provide } from '@venizia/ardor';

@configuration()
export class ChargeRemoteConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restOptions() {
    return { url: '/unused' };
  }

  @provide({ key: CoreBindings.I18N_PROVIDER_OPTIONS })
  i18nOptions() {
    return { i18nSources: { en: englishMessages }, languages: [{ locale: 'en', name: 'English' }] };
  }
}
