import { describe, expect, jest, spyOn, test } from 'bun:test';
import { Rejection } from '@venizia/dev-configs/testing';
import { BrowserFile } from '#src/browser/file';

// BrowserFile keeps the delay private: this is its value.
const REVOKE_DELAY_MS = 30_000;

describe('BrowserFile.save', () => {
  const stubDocument = () => {
    const clicks: Array<{ href: string; download: string; isAttached: boolean }> = [];
    let isAttached = false;
    const anchor = {
      href: '',
      download: '',
      click: () => {
        clicks.push({ href: anchor.href, download: anchor.download, isAttached });
      },
      remove: () => {
        isAttached = false;
      },
    };
    const body = {
      append: () => {
        isAttached = true;
      },
    };
    const hadDocument = Reflect.has(globalThis, 'document');
    const originalDocument = Reflect.get(globalThis, 'document');
    Reflect.set(globalThis, 'document', {
      createElement: () => {
        return anchor;
      },
      body,
    });
    const created: Array<Blob> = [];
    const revoked: Array<string> = [];
    const createSpy = spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      created.push(blob instanceof Blob ? blob : new Blob());

      return 'blob:stub-1';
    });
    const revokeSpy = spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revoked.push(url);
    });

    return {
      clicks,
      created,
      revoked,
      restore: () => {
        createSpy.mockRestore();
        revokeSpy.mockRestore();

        if (hadDocument) {
          Reflect.set(globalThis, 'document', originalDocument);
        } else {
          Reflect.deleteProperty(globalThis, 'document');
        }
      },
    };
  };

  test('clicks an attached anchor that downloads the blob under the file name, then revokes the URL later', () => {
    jest.useFakeTimers();
    const stub = stubDocument();
    const blob = new Blob(['a,b']);

    try {
      BrowserFile.save({ blob, filename: 'report.csv' });

      expect(stub.created).toEqual([blob]);
      expect(stub.clicks).toEqual([
        { href: 'blob:stub-1', download: 'report.csv', isAttached: true },
      ]);
      // Not revoked in the click itself, nor until the delay has passed.
      expect(stub.revoked).toEqual([]);
      jest.advanceTimersByTime(REVOKE_DELAY_MS - 1);
      expect(stub.revoked).toEqual([]);

      jest.advanceTimersByTime(1);
      expect(stub.revoked).toEqual(['blob:stub-1']);
    } finally {
      stub.restore();
      jest.useRealTimers();
    }
  });

  test('falls back to "download" when the file name is missing or empty', () => {
    const stub = stubDocument();

    try {
      BrowserFile.save({ blob: new Blob(['x']) });
      BrowserFile.save({ blob: new Blob(['x']), filename: '' });

      expect(
        stub.clicks.map((entry) => {
          return entry.download;
        }),
      ).toEqual(['download', 'download']);
    } finally {
      stub.restore();
    }
  });

  test('throws without a document', () => {
    const hadDocument = Reflect.has(globalThis, 'document');
    const originalDocument = Reflect.get(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'document');

    try {
      expect(() => {
        return BrowserFile.save({ blob: new Blob(['x']) });
      }).toThrow('no document');
    } finally {
      if (hadDocument) {
        Reflect.set(globalThis, 'document', originalDocument);
      }
    }
  });
});

describe('BrowserFile.toDataURL and the file readers', () => {
  // Bun has no FileReader, so a stub stands in: it reports a result (or an error) on the next tick,
  // like the browser's. The suite also removes Promise.withResolvers (ES2024), which a Chrome 101
  // WebView lacks, to prove toDataURL does not need it.
  type TStubReaderOptions = { fail?: boolean; text: string };

  const withStubReader = async (
    opts: TStubReaderOptions,
    run: () => Promise<void>,
  ): Promise<void> => {
    const globals = globalThis as unknown as Record<string, unknown>;
    const originalReader = globals.FileReader;
    const originalWithResolvers = (Promise as unknown as Record<string, unknown>).withResolvers;

    class StubFileReader {
      result: string | null = null;
      onloadend: (() => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;

      readAsDataURL(blob: Blob) {
        queueMicrotask(() => {
          if (opts.fail) {
            this.onerror?.(new Error('read failed'));

            return;
          }

          this.result = `data:${blob.type};base64,${Buffer.from(opts.text).toString('base64')}`;
          this.onloadend?.();
        });
      }
    }

    globals.FileReader = StubFileReader;
    delete (Promise as unknown as Record<string, unknown>).withResolvers;

    try {
      await run();
    } finally {
      globals.FileReader = originalReader;
      (Promise as unknown as Record<string, unknown>).withResolvers = originalWithResolvers;
    }
  };

  test('toDataURL resolves a data URL for a Blob, without Promise.withResolvers', async () => {
    await withStubReader({ text: 'ARDOR test content' }, async () => {
      expect(typeof (Promise as unknown as Record<string, unknown>).withResolvers).toBe(
        'undefined',
      );

      const blob = new Blob(['ARDOR test content'], { type: 'text/plain' });
      const dataURL = await BrowserFile.toDataURL({ blob });

      expect(dataURL.startsWith('data:text/plain')).toBe(true);
      expect(dataURL.endsWith(`;base64,${btoa('ARDOR test content')}`)).toBe(true);
    });
  });

  test('toDataURL rejects when the reader fails', async () => {
    await withStubReader({ fail: true, text: '' }, async () => {
      const blob = new Blob(['ARDOR test content'], { type: 'text/plain' });
      const error = await Rejection.of({ task: BrowserFile.toDataURL({ blob }) });

      expect((error as Error).message).toBe('read failed');
    });
  });
});
