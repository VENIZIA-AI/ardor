import { datasource, DefaultNetworkRequestService } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

// Declared, never listed: the build finds every decorated class under src/ and the application binds
// it. A relative baseURL resolves against the page, and Vite proxies `/api` to the stub API.
@datasource()
export class APIDataSource extends HTTPDataSource {
  constructor() {
    super({
      baseURL: '/api',
      resolvers: { authToken: DefaultNetworkRequestService.readAuthTokenFromStorage },
    });
  }
}
