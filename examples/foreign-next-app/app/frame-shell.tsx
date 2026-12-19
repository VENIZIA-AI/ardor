'use client';

import { ForeignFrame } from '@venizia/ardor/remote';
import { InventoryCommands, InventoryContract } from 'foreign-host/contract';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { keepFrameHistoryInPlace } from './frame-history';
import { FrameRouter } from './frame-router';

keepFrameHistoryInPlace();

/**
 * One handshake for the page: React runs an effect twice in development, and a second `connect` would make the host
 * close the channel of the first.
 */
let connection: ReturnType<typeof ForeignFrame.connect> | undefined;

const connectOnce = (): ReturnType<typeof ForeignFrame.connect> => {
  connection ??= ForeignFrame.connect({ contractVersion: InventoryContract.version });

  return connection;
};

/** The framed page's side of the host: the channel, the COUNT_ITEMS answer and the route kept in step with the host. */
export const FrameShell = (props: { children: ReactNode }) => {
  const pathname = usePathname();
  const router = useRouter();
  const frameRouter = useRef<FrameRouter | undefined>(undefined);
  const [failure, setFailure] = useState('');

  frameRouter.current ??= new FrameRouter({ pathname, push: router.push });

  useEffect(() => {
    frameRouter.current?.update({ pathname, push: router.push });
  }, [pathname, router]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let isDone = false;

    connectOnce().then(
      (channel) => {
        const target = frameRouter.current;

        if (isDone || !target) {
          return;
        }

        channel.bind({
          command: InventoryCommands.COUNT_ITEMS,
          schema: InventoryContract.commands.COUNT_ITEMS,
          handler: () => {
            return { sku: 'CONSOLE-1', count: 6 };
          },
        });

        // After the channel opens: this sends READY, and the host answers with the deep link.
        stop = ForeignFrame.syncRoute({ channel, router: target });
      },
      (error: unknown) => {
        setFailure(error instanceof Error ? error.message : String(error));
      },
    );

    return () => {
      isDone = true;
      stop?.();
    };
  }, []);

  return (
    <div>
      <nav>
        <Link href="/">Console</Link> <Link href="/orders">Orders</Link>{' '}
        <Link href="/about">About</Link>
      </nav>
      {failure ? <p>{failure}</p> : null}
      {props.children}
    </div>
  );
};
