import { Feature } from '@venizia/ardor';
import { lazy } from 'react';
import { FeatureChargeService } from './service';

const ChargeList = lazy(() => {
  return import('./charge-list');
});

export const chargeFeature = Feature.define({
  name: 'charge',
  resources: [{ name: 'charges', list: ChargeList }],
  artifacts: { services: [FeatureChargeService] },
});
