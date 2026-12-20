import { service } from '@venizia/ignis-kernel/metadata';
import { HEAVY } from '#src/mixed/charge/heavy';

@service()
export class MixedChargeService {
  weigh(): number {
    return HEAVY.length;
  }
}
