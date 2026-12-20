import { AuthRecoveryHelper } from '#src/auth/recovery.helper';
import { DefaultAuthService } from '#src/auth/service';
import { CoreBindings, type IApplicationInfo } from '#src/common/index';
import { FakeStorage } from '#src/testing/index';
import { BindingKey, Container } from '@venizia/ignis-inversion';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

const serviceOf = (id: string): DefaultAuthService => {
  const info: IApplicationInfo = { name: 'app', version: '1', description: '', id };
  const container = new Container();

  container.bind({ key: CoreBindings.APPLICATION_INFO }).toValue(info);
  container.bind({ key: BindingKey.build<unknown>({ key: 'services.Auth' }) }).toClass(DefaultAuthService);

  return container.get<DefaultAuthService>({
    key: BindingKey.build<DefaultAuthService>({ key: 'services.Auth' }),
  });
};

describe('probe: two applications with one application id in one tab', () => {
  let restore = () => {};

  beforeEach(() => {
    restore = new FakeStorage().install();
  });

  afterEach(() => {
    restore();
  });

  test('Q3 the second service reads the first one session, but its subscribers hear nothing', () => {
    const host = serviceOf('shared');
    const remote = serviceOf('shared');
    const heard: string[] = [];
    const stop = remote.subscribe({
      listener: () => {
        return heard.push(remote.getAuth()?.value ?? 'signed-out');
      },
    });

    host.saveAuth({ userId: 'alice', token: { value: 'alice-token', type: 'Bearer' } });

    // The same storage: the read sees the sign-in. No storage event reaches the writing tab: nobody tells the subscribers.
    expect(remote.getAuth()?.value).toBe('alice-token');
    expect(heard).toEqual([]);

    host.cleanUp();
    expect(remote.getAuth()).toBeNull();
    expect(heard).toEqual([]);
    stop();
  });

  test('Q4 two services refresh at once: each runs its own refresh', async () => {
    let calls = 0;
    const make = () => {
      return new AuthRecoveryHelper({
        getRefreshTokenPath: () => {
          return '/refresh';
        },
        refresh: async () => {
          calls += 1;
          await Bun.sleep(10);

          return true;
        },
        onFailure: async () => {},
        isNoAuthPath: () => {
          return false;
        },
      });
    };
    const first = make();
    const second = make();

    const outcomes = await Promise.all([first.refresh(), first.refresh(), second.refresh()]);

    // One helper joins its own callers; a second helper starts a second refresh.
    expect(outcomes).toEqual([true, true, true]);
    expect(calls).toBe(2);
  });
});
