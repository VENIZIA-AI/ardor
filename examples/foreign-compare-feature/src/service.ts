import { service } from '@venizia/ignis-kernel/metadata';
import { HEAVY } from './heavy';

@service()
export class FeatureChargeService {
  weigh(): number {
    return HEAVY.length;
  }
}
