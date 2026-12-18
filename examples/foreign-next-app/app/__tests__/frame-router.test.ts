import { describe, expect, test } from 'bun:test';

import { FrameRouter } from '../frame-router';

const make = () => {
  const pushed: string[] = [];
  const router = new FrameRouter({
    pathname: '/',
    push: (to) => {
      pushed.push(to);
    },
  });

  return { router, pushed };
};

describe('FrameRouter', () => {
  test('starts at the pathname it is given', () => {
    expect(make().router.state.location.pathname).toBe('/');
  });

  test('tells its listeners when the pathname changes, and not when it stays', () => {
    const { router } = make();
    const seen: string[] = [];

    router.subscribe((state) => {
      seen.push(state.location.pathname);
    });
    router.update({ pathname: '/orders', push: () => {} });
    router.update({ pathname: '/orders', push: () => {} });
    router.update({ pathname: '/about', push: () => {} });

    expect(seen).toEqual(['/orders', '/about']);
    expect(router.state.location.pathname).toBe('/about');
  });

  test('stops telling a listener that unsubscribed', () => {
    const { router } = make();
    const seen: string[] = [];
    const stop = router.subscribe((state) => {
      seen.push(state.location.pathname);
    });

    stop();
    router.update({ pathname: '/orders', push: () => {} });

    expect(seen).toEqual([]);
  });

  test('navigates with the latest push it was given', () => {
    const { router, pushed } = make();
    const later: string[] = [];

    router.update({
      pathname: '/',
      push: (to) => {
        later.push(to);
      },
    });
    router.navigate('/about');

    expect(pushed).toEqual([]);
    expect(later).toEqual(['/about']);
  });
});
