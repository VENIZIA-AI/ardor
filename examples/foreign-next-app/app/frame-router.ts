import type { IForeignFrameRouter } from '@venizia/ardor/remote';

type TListener = Parameters<IForeignFrameRouter['subscribe']>[0];

/**
 * The router of the framed page as ForeignFrame.syncRoute wants it. The Next App Router has no subscribe: the page
 * feeds this object the pathname `usePathname` answers (`update`) and the `push` of `useRouter`.
 */
export class FrameRouter implements IForeignFrameRouter {
  private pathname: string;
  private push: (to: string) => void;
  private readonly listeners = new Set<TListener>();

  constructor(opts: { pathname: string; push: (to: string) => void }) {
    this.pathname = opts.pathname;
    this.push = opts.push;
  }

  get state() {
    return { location: { pathname: this.pathname } };
  }

  subscribe(listener: TListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  navigate(to: string): void {
    this.push(to);
  }

  update(opts: { pathname: string; push: (to: string) => void }): void {
    this.push = opts.push;

    if (opts.pathname === this.pathname) {
      return;
    }

    this.pathname = opts.pathname;

    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
