import type { IIPCTypedChannel, ILooseIPCContract } from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import { ForeignCommands, ForeignScopes } from '../../wire/common/constants/index.ts';
import type { IForeignLeaveAnswer } from '../../wire/common/types.ts';
import type { IForeignOutletProps } from '../common/types.ts';
import { useForeignHost } from '../contexts/host.context.tsx';
import { ForeignMount } from '../mount/mount.ts';
import type { IForeignMounted } from '../mount/mount.ts';
import { ConstClass, DurationUnits } from '@venizia/ignis-helpers/common';
import type { IDuration, TConstValue } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';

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

const LEAVE_TIMEOUT: IDuration = { unit: DurationUnits.SECOND, value: 3 };

/**
 * Asks the remote whether the user may leave. Only an answer of `{ isAllowed: false }` blocks; no channel, a
 * timeout, an unserved command or any other failure lets the user leave, so a broken remote never traps them.
 */
export const checkLeave = async (opts: {
  channel: IIPCTypedChannel<ILooseIPCContract> | undefined;
  timeout?: IDuration;
  signal?: AbortSignal;
}): Promise<IForeignLeaveAnswer> => {
  const { channel, timeout, signal } = opts;

  if (!channel) {
    return { isAllowed: true };
  }

  try {
    const answer: unknown = await channel.invoke({
      command: ForeignCommands.CHECK_LEAVE,
      timeout: timeout ?? LEAVE_TIMEOUT,
      signal,
    });
    const isBlocked =
      typeof answer === 'object' && answer !== null && Reflect.get(answer, 'isAllowed') === false;

    return { isAllowed: !isBlocked };
  } catch (error) {
    LoggerFactory.getLogger([ForeignScopes.OUTLET]).debug(
      'Leave check got no answer, the user may leave | Remote: %s | Error: %o',
      channel.remote,
      error,
    );

    return { isAllowed: true };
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
  const { remote, basePath, props: remoteProps } = props;
  const { ipc } = host;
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
          container,
          basePath,
          isFresh: attempt > 0,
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
          callHost({
            name: 'onError',
            call: () => {
              latest.onError?.({ remote, error });
            },
          });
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
                return checkLeave({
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
  }, [remote, basePath, attempt]);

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
