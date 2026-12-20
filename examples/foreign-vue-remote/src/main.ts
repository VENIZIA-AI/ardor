import provider from '#src/expose';
import { getError } from '@venizia/ignis-inversion';

// The remote on its own page: no host, so no channel; a token request answers that none is open.
const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[main] The page has no #root element' });
}

await provider().render({ dom: root, basename: '/' });
