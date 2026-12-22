import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import { ConstClass, type IDuration } from '@venizia/ignis-helpers/common';
import type { TConstValue } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { IIPCChannel, ILooseIPCContract } from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import { ForeignScopes } from '../../wire/common/constants/index.ts';
import { ForeignChannelLinks } from '../channel/channel.hook.ts';
import { preferDefined } from '../common/prefer-defined.ts';
import type { IForeignOutletProps } from '../common/types.ts';
import { useForeignHost } from '../contexts/host.context.tsx';
import { ForeignMount } from '../mount/mount.ts';
import type { IForeignMounted } from '../mount/mount.ts';
import { ForeignHostNavigation } from '../navigation/navigation.ts';

class ForeignOutletPhases extends ConstClass {
  static readonly LOADING = 'LOADING';
  static readonly MOUNTED = 'MOUNTED';
  static readonly FAILED = 'FAILED';
}

type TForeignOutletPhase = TConstValue<typeof ForeignOutletPhases>;

interface IForeignOutletState {
  phase: TForeignOutletPhase;
  error?: unknown;
}

/** A host callback that throws must not reject the mount queue: `stop` would be skipped and the remote would leak. */
const callHost = (opts: { name: string; call: () => void }): void => {
  try {
    opts.call();
  } catch (error) {
    LoggerFactory.getLogger([ForeignScopes.OUTLET]).error(
      'Host callback %s failed | Error: %o',
      opts.name,
      error,
    );
  }
};

const Instance = (props: IForeignOutletProps): ReactElement => {
  const host = useForeignHost();
  const { remote, basePath, props: remoteProps, location, navigate } = props;
  const { ipc } = host;
  const fallback = {
    loading: preferDefined({ over: props.fallback?.loading, base: host.fallback?.loading }),
    error: preferDefined({ over: props.fallback?.error, base: host.fallback?.error }),
  };
  const [state, setState] = useState<IForeignOutletState>({ phase: ForeignOutletPhases.LOADING });
  const [attempt, setAttempt] = useState(0);
  const navigationRef = useRef<ForeignHostNavigation>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const hasErrorView = fallback.error !== undefined;
  const [linked, setLinked] = useState<{ channel: IIPCChannel; leaveTimeout?: IDuration }>();
  const link = ForeignChannelLinks.of({ handle: props.channel });
  const snapshot = {
    remotes: host.remotes,
    ipc,
    remoteProps,
    leaveTimeout: host.leaveTimeout,
    heartbeat: host.heartbeat,
    onError: host.onError,
    onMounted: props.onMounted,
    hasErrorView,
    route: location && navigate ? { location, navigate } : undefined,
  };
  const latestRef = useRef(snapshot);

  useEffect(() => {
    latestRef.current = snapshot;

    if (snapshot.route) {
      navigationRef.current?.update(snapshot.route);
    }
  });

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return undefined;
    }

    let isCancelled = false;
    let isLost = false;
    let mounted: IForeignMounted | undefined;
    const controller = new AbortController();
    const { route } = latestRef.current;
    const navigation = route && new ForeignHostNavigation({ ...route, basePath });

    navigationRef.current = navigation;

    const run = async (): Promise<void> => {
      if (isCancelled) {
        return;
      }

      const latest = latestRef.current;

      setState({ phase: ForeignOutletPhases.LOADING });

      const fail = (error: unknown): void => {
        const current = latestRef.current;

        if (isCancelled) {
          return;
        }

        setState({ phase: ForeignOutletPhases.FAILED, error });

        if (current.onError) {
          callHost({
            name: 'onError',
            call: () => {
              current.onError?.({ remote, error });
            },
          });
        } else if (!current.hasErrorView) {
          LoggerFactory.getLogger([ForeignScopes.OUTLET]).error(
            'Mount failed | Remote: %s | Error: %o',
            remote,
            error,
          );
        }
      };

      try {
        const result = await ForeignMount.mount({
          remotes: latest.remotes,
          remote,
          container,
          basePath,
          isFresh: attempt > 0,
          props: latest.remoteProps,
          ipc: latest.ipc,
          navigation: navigation?.navigation,
          leaveTimeout: latest.leaveTimeout,
          heartbeat: latest.heartbeat,
          onLost: ({ error }) => {
            if (!isCancelled && !isLost) {
              isLost = true;
              setLinked(undefined);
              fail(error);
            }
          },
          signal: controller.signal,
        });
        mounted = result;
      } catch (error) {
        fail(error);

        return;
      }

      if (!isCancelled && !isLost) {
        setState({ phase: ForeignOutletPhases.MOUNTED });
        const channel = mounted?.channel;

        setLinked(
          mounted?.raw ? { channel: mounted.raw, leaveTimeout: mounted.leaveTimeout } : undefined,
        );

        callHost({
          name: 'onMounted',
          call: () => {
            latestRef.current.onMounted?.({ channel });
          },
        });
      }
    };

    const stop = async (): Promise<void> => {
      try {
        await mounted?.destroy();
      } catch (error) {
        LoggerFactory.getLogger([ForeignScopes.OUTLET]).error('Destroy failed | Error: %o', error);
      }

      mounted = undefined;
    };

    queueRef.current = queueRef.current.then(run);

    return () => {
      isCancelled = true;
      controller.abort();
      navigation?.close();
      setLinked(undefined);
      queueRef.current = queueRef.current.then(stop);
    };
  }, [remote, basePath, attempt]);

  const isForeignHandle = props.channel !== undefined && link === undefined;

  useEffect(() => {
    if (isForeignHandle) {
      LoggerFactory.getLogger([ForeignScopes.OUTLET]).warn(
        'The channel prop is not a handle of ForeignChannelHook, so it is never filled | Remote: %s',
        remote,
      );
    }
  }, [isForeignHandle, remote]);

  useEffect(() => {
    if (!link || !linked) {
      return undefined;
    }

    ForeignChannelLinks.attach({
      link,
      channel: linked.channel,
      leaveTimeout: linked.leaveTimeout,
    });

    return () => {
      ForeignChannelLinks.detach({ link, channel: linked.channel });
    };
  }, [link, linked]);

  return (
    <>
      {state.phase === ForeignOutletPhases.LOADING ? fallback.loading : null}
      {state.phase === ForeignOutletPhases.FAILED
        ? fallback.error?.({
            error: state.error,
            retry: () => {
              setAttempt((value) => {
                return value + 1;
              });
            },
          })
        : null}
      <div ref={containerRef} />
    </>
  );
};

/**
 * Shows a remote application. The context's `ForeignHostProvider` supplies the loader, channel
 * server, identity and fallback; a prop that is not `undefined` beats it. The remote remounts when
 * its name, the tenant or the user changes. The identity only forms that key: the remote never
 * receives it.
 */
export const ForeignOutlet = <T extends IIPCContract = ILooseIPCContract>(
  props: IForeignOutletProps<T>,
): ReactElement => {
  const host = useForeignHost();
  const tenantId = preferDefined({ over: props.identity?.tenantId, base: host.identity.tenantId });
  const userId = preferDefined({ over: props.identity?.userId, base: host.identity.userId });
  const key = `${props.remote}:${tenantId ?? ''}:${userId ?? ''}`;

  return <Instance key={key} {...props} />;
};
