import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { useForeignHost } from './context.tsx';
import type { IIPCContract, ILooseIPCContract } from '../ipc/index.ts';
import { ForeignLeave } from './leave.ts';
import type { IForeignOutletProps } from './types.ts';
import { ForeignMount, type IForeignMounted } from './mount.ts';
import { ForeignScopes } from '../wire/index.ts';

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

const preferDefined = <T,>(opts: { over: T | undefined; base: T | undefined }): T | undefined => {
  if (opts.over === undefined) {
    return opts.base;
  }

  return opts.over;
};

const Instance = (props: IForeignOutletProps): ReactElement => {
  const host = useForeignHost();
  const { remote, expose, basePath, isFresh, props: remoteProps } = props;
  const ipc = props.ipc ?? host.ipc;
  const fallback = {
    loading: preferDefined({ over: props.fallback?.loading, base: host.fallback?.loading }),
    error: preferDefined({ over: props.fallback?.error, base: host.fallback?.error }),
  };
  const [state, setState] = useState<IForeignOutletState>({ phase: ForeignOutletPhases.LOADING });
  const [attempt, setAttempt] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const hasErrorView = fallback.error !== undefined;
  const latestRef = useRef({
    remotes: host.remotes,
    ipc,
    remoteProps,
    onError: host.onError,
    onMounted: props.onMounted,
    onBeforeLeave: props.onBeforeLeave,
    hasErrorView,
  });

  useEffect(() => {
    latestRef.current = {
      remotes: host.remotes,
      ipc,
      remoteProps,
      onError: host.onError,
      onMounted: props.onMounted,
      onBeforeLeave: props.onBeforeLeave,
      hasErrorView,
    };
  });

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return undefined;
    }

    let isCancelled = false;
    let mounted: IForeignMounted | undefined;

    const run = async (): Promise<void> => {
      if (isCancelled) {
        return;
      }

      const latest = latestRef.current;

      setState({ phase: ForeignOutletPhases.LOADING });

      try {
        const result = await ForeignMount.mount({
          remotes: latest.remotes,
          remote,
          expose,
          container,
          basePath,
          isFresh: isFresh === true || attempt > 0,
          props: latest.remoteProps,
          ipc: latest.ipc,
        });
        mounted = result;
      } catch (error) {
        if (isCancelled) {
          return;
        }

        setState({ phase: ForeignOutletPhases.FAILED, error });

        if (latest.onError) {
          latest.onError({ remote, error });
        } else if (!latest.hasErrorView) {
          LoggerFactory.getLogger([ForeignScopes.OUTLET]).error(
            'Mount failed | Remote: %s | Error: %o',
            remote,
            error,
          );
        }

        return;
      }

      if (!isCancelled) {
        setState({ phase: ForeignOutletPhases.MOUNTED });
        const channel = mounted?.channel;

        callHost({
          name: 'onMounted',
          call: () => {
            latestRef.current.onMounted?.({ channel });
          },
        });
        callHost({
          name: 'onBeforeLeave',
          call: () => {
            latestRef.current.onBeforeLeave?.({
              check: (options) => {
                return ForeignLeave.check({
                  channel,
                  timeout: options?.timeout,
                  signal: options?.signal,
                });
              },
            });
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
      queueRef.current = queueRef.current.then(stop);
    };
  }, [remote, expose, basePath, isFresh, attempt]);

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
