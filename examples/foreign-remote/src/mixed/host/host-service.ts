import { service } from '@venizia/ignis-kernel/metadata';

@service()
export class MixedHostService {
  name(): string {
    return 'host';
  }
}
