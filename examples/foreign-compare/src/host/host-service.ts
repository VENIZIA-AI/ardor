import { service } from '@venizia/ignis-kernel/metadata';

@service()
export class HostChargeService {
  name(): string {
    return 'host';
  }
}
