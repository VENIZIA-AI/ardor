import { GlobalRegistrator } from '@happy-dom/global-registrator';

const native = {
  fetch: globalThis.fetch,
  Request: globalThis.Request,
  Response: globalThis.Response,
  Headers: globalThis.Headers,
  FormData: globalThis.FormData,
  Blob: globalThis.Blob,
  File: globalThis.File,
  AbortController: globalThis.AbortController,
  URL: globalThis.URL,
  URLSearchParams: globalThis.URLSearchParams,
};

/**
 * Registers happy-dom and gives Bun's networking back to the runtime: `Bun.serve` rejects a happy-dom
 * `Response`. With `stylesheetsLoad` a `<link rel=stylesheet>` fires `load` at once; with `false`, `error`;
 * with `'never'`, neither.
 */
let patched: { descriptor: PropertyDescriptor | undefined } | undefined;

export function registerDom(opts: { stylesheetsLoad: boolean | 'never' }) {
  GlobalRegistrator.register({
    url: 'http://localhost/',
    settings: {
      disableCSSFileLoading: true,
      handleDisabledFileLoadingAsSuccess: opts.stylesheetsLoad !== false,
    },
  });

  if (opts.stylesheetsLoad === 'never') {
    patched = {
      descriptor: Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'dispatchEvent'),
    };
    Reflect.set(HTMLLinkElement.prototype, 'dispatchEvent', () => {
      return false;
    });
  }

  const entries = Object.entries(native);

  for (const [name, value] of entries) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
}

export async function unregisterDom() {
  if (patched !== undefined) {
    if (patched.descriptor === undefined) {
      Reflect.deleteProperty(HTMLLinkElement.prototype, 'dispatchEvent');
    } else {
      Object.defineProperty(HTMLLinkElement.prototype, 'dispatchEvent', patched.descriptor);
    }

    patched = undefined;
  }

  await GlobalRegistrator.unregister();
}
