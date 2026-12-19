import type { IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { ForeignEventData } from '../ipc/contracts/foreign.event.ts';
import { ForeignEvents } from '../ipc/common/constants/index.ts';
import { IPCMessageTypes } from '../ipc/common/constants/index.ts';
import { type TIPCMessage } from '../ipc/common/types.ts';
import { ForeignScopes } from '../wire/common/constants/index.ts';
import { ForeignDurations } from '../wire/durations.ts';

/** The history writes of a frame are limited by time: a page must not fill the Back button. */
class FrameHistoryLimits {
  /** How long a refused history write waits before it is tried again, in milliseconds. */
  static readonly RETRY_MS = 1000;
}

/** Options of `FrameHistory`. */
export interface IFrameHistoryOptions {
  /** The path the host shows the remote under: a framed route `/a` is written as `basePath/a`. */
  basePath: string;
  /** The iframe the frame sizes with `RESIZE`. */
  frame: HTMLIFrameElement;
  /** The time a route waits before it adds an entry. @default 500 milliseconds */
  pushInterval?: IDuration;
  /** False leaves the address bar alone: no route is written and no `NAVIGATE` is sent. @default true */
  isRouting?: boolean;
  /** Sends a message to the frame. */
  send: (opts: { message: TIPCMessage }) => void;
}

/**
 * The host's side of the framework events of a frame: the host owns the browser history. It writes at most one
 * entry for each animation frame, the last path winning, and keeps a path the browser refused for the next try,
 * so a frame that sends routes in a loop never makes the host throw. It follows the address bar with the Navigation
 * API where the browser has it (a link of the host inside the base path counts), and with `popstate` elsewhere.
 */
export class FrameHistory {
  private readonly base: string;
  private readonly logger = LoggerFactory.getLogger([ForeignScopes.FRAME]);
  private pending: string | undefined;
  private current: string | undefined;
  private isScheduled = false;
  /**
   * When the last NAVIGATE went out. A route within `pushMs` of it is the frame's answer (a redirect, say) and replaces
   * the entry; a later one pushes. A redirect slower than `pushMs` adds an entry.
   */
  private lastNavigate = 0;
  private lastPush = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private isClosed = false;
  private isWriting = false;
  private readonly pushMs: number;
  private readonly navigation = globalThis.navigation;
  private readonly onPop = (): void => {
    this.navigate();
  };

  private readonly onEntry = (event: Event): void => {
    if (this.isWriting) {
      return;
    }

    const path = this.read();
    const type: unknown = Reflect.get(event, 'navigationType');
    const isMove = type === 'push' || type === 'traverse';

    if (path !== undefined && (isMove || path !== this.current)) {
      this.navigate();
    }
  };

  constructor(private readonly opts: IFrameHistoryOptions) {
    this.base = new URL(
      `/${opts.basePath.replace(/^\/+|\/+$/g, '')}`,
      globalThis.location.origin,
    ).pathname.replace(/^\/$/, '');
    this.pushMs = ForeignDurations.read({
      name: 'the frame history',
      option: 'the push interval',
      value: opts.pushInterval,
      fallback: ForeignDurations.PUSH,
      isZeroAllowed: true,
    });
    this.current = this.read();

    if (opts.isRouting === false) {
      return;
    }

    if (this.navigation) {
      this.navigation.addEventListener('currententrychange', this.onEntry);
    } else {
      globalThis.addEventListener('popstate', this.onPop);
    }
  }

  /** Acts on a message the frame sent; every other message is none of its business. */
  handle(opts: { message: TIPCMessage }): void {
    const { message } = opts;

    if (message.type !== IPCMessageTypes.EMIT) {
      return;
    }

    const isRouting = this.opts.isRouting !== false;

    switch (message.event) {
      case ForeignEvents.ROUTE: {
        if (!isRouting) {
          return;
        }

        const path = ForeignEventData.path({ data: message.data });

        if (path !== undefined) {
          this.pending = this.encode({ path });
          this.schedule();
        }

        return;
      }
      case ForeignEvents.READY: {
        if (!isRouting) {
          return;
        }

        this.announce();

        return;
      }
      case ForeignEvents.RESIZE: {
        const height = ForeignEventData.height({ data: message.data });

        if (height !== undefined) {
          this.opts.frame.style.height = `${height}px`;
        }

        return;
      }
      case ForeignEvents.ERROR: {
        const reason = ForeignEventData.message({ data: message.data });

        if (reason !== undefined) {
          this.logger.error('The frame reported an error | Message: %s', reason);
        }

        return;
      }
      default: {
        return;
      }
    }
  }

  close(): void {
    this.isClosed = true;
    this.navigation?.removeEventListener('currententrychange', this.onEntry);
    globalThis.removeEventListener('popstate', this.onPop);
    clearTimeout(this.retry);
  }

  /** Tells a frame that has just connected which page the address bar shows, so a deep link opens it. */
  announce(): void {
    const path = this.read();

    if (path !== undefined && path !== '/') {
      this.navigate();
    }
  }

  /** The path as the address bar writes it, so a raw and an encoded form of one page compare equal. */
  private encode(opts: { path: string }): string {
    const { pathname } = new URL(`${this.base}${opts.path}`, globalThis.location.origin);

    return pathname.slice(this.base.length) || '/';
  }

  private read(): string | undefined {
    const { pathname } = globalThis.location;
    const { base } = this;

    if (pathname !== base && !pathname.startsWith(`${base}/`)) {
      return undefined;
    }

    return pathname.slice(base.length) || '/';
  }

  private navigate(): void {
    const path = this.read();

    if (path === undefined) {
      return;
    }

    this.pending = undefined;
    clearTimeout(this.retry);
    this.retry = undefined;
    this.current = path;
    this.lastNavigate = Date.now();
    this.opts.send({
      message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path } },
    });
  }

  private schedule(): void {
    if (this.isScheduled || this.retry !== undefined) {
      return;
    }

    this.isScheduled = true;

    const run = (): void => {
      this.isScheduled = false;
      this.flush();
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(run);
    } else {
      setTimeout(run, 0);
    }
  }

  private flush(): void {
    const { pending } = this;

    if (this.isClosed || pending === undefined) {
      return;
    }

    if (pending === this.current || this.read() === undefined) {
      this.pending = undefined;

      return;
    }

    const now = Date.now();
    const isReplace = now - Math.max(this.lastPush, this.lastNavigate) < this.pushMs;
    const url = `${this.base}${pending}`;
    this.isWriting = true;

    try {
      if (isReplace) {
        globalThis.history.replaceState(globalThis.history.state, '', url);
      } else {
        globalThis.history.pushState(null, '', url);
        this.lastPush = now;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') {
        this.retry = setTimeout(() => {
          this.retry = undefined;
          this.flush();
        }, FrameHistoryLimits.RETRY_MS);

        return;
      }

      this.pending = undefined;
      this.logger.warn('The history write failed | Error: %o', error);

      return;
    } finally {
      this.isWriting = false;
    }

    this.current = pending;
    this.pending = undefined;
  }
}
