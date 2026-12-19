import { datasource, DefaultNetworkRequestService } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

// Never listed by name: `AutoArtifacts` in `artifacts()` finds every decorated class under src/.
// A relative baseURL resolves against the page, and Vite proxies `/api` to the stub API.
@datasource()
export class APIDataSource extends HTTPDataSource {
  constructor() {
    super({
      baseURL: '/api',
      resolvers: { authToken: DefaultNetworkRequestService.readAuthTokenFromStorage },
    });
  }
}
