import { ConstClass } from '@venizia/ignis-helpers/common';

/** The events ARDOR itself acts on between a host and a framed app. */
export class ForeignEvents extends ConstClass {
  /** Frame to host: the page changed; the host writes the history. */
  static readonly ROUTE = 'foreign.route';
  /** Host to frame: the user went Back or Forward, or opened a deep link. */
  static readonly NAVIGATE = 'foreign.navigate';
  /** Frame to host: the height the page needs, in pixels. */
  static readonly RESIZE = 'foreign.resize';
  /** Frame to host: an error the page wants the host to log. */
  static readonly ERROR = 'foreign.error';
}

/** The rules for a path a frame sends: it lands in the host's address bar, so it is never trusted. */
export class ForeignPaths {
  static readonly MAX_LENGTH = 2048;
  /** A percent sign that is not a pair of hex digits, or that hides a `.`, `/` or `\` from the checks. */
  private static readonly ENCODED_UNSAFE = /%(?![0-9a-f]{2})|%(?:2e|2f|5c)/i;
  /** The tallest frame a page can ask for, in pixels. */
  static readonly MAX_HEIGHT = 100_000;

  /**
   * True for a path of one `/`, at most 2048 long, with no query, fragment, control character, backslash or
   * `.` and `..` segment, and no percent-encoded `.`, `/` or `\`.
   */
  static isValid(value: unknown): value is string {
    return (
      typeof value === 'string' &&
      value.length <= ForeignPaths.MAX_LENGTH &&
      value.startsWith('/') &&
      !value.startsWith('//') &&
      !ForeignPaths.hasUnsafe({ value }) &&
      value.split('/').every((segment) => {
        return ForeignPaths.isSafeSegment({ segment });
      })
    );
  }

  /** The first 1000 characters of a text from a frame, without control characters, so it cannot forge a log line. */
  static clean(opts: { text: string }): string {
    return Array.from(opts.text.slice(0, 1000), (char) => {
      const code = char.codePointAt(0) ?? 0;

      return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : char;
    }).join('');
  }

  private static isSafeSegment(opts: { segment: string }): boolean {
    const { segment } = opts;

    return segment !== '.' && segment !== '..' && !ForeignPaths.ENCODED_UNSAFE.test(segment);
  }

  private static hasUnsafe(opts: { value: string }): boolean {
    return Array.from(opts.value).some((char) => {
      const code = char.codePointAt(0) ?? 0;
      const isControl = code < 0x20 || (code >= 0x7f && code <= 0x9f);
      const isBidi = (code >= 0x2028 && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

      return isControl || isBidi || '\\?#'.includes(char);
    });
  }
}

/** Reads the fields of the framework events; `undefined` when a field is missing or not valid. */
export class ForeignEventData {
  static path(opts: { data: unknown }): string | undefined {
    const path = ForeignEventData.field({ data: opts.data, key: 'path' });

    return ForeignPaths.isValid(path) ? path : undefined;
  }

  static height(opts: { data: unknown }): number | undefined {
    const height = ForeignEventData.field({ data: opts.data, key: 'height' });

    return typeof height === 'number' && height > 0 && height <= ForeignPaths.MAX_HEIGHT
      ? height
      : undefined;
  }

  static message(opts: { data: unknown }): string | undefined {
    const message = ForeignEventData.field({ data: opts.data, key: 'message' });

    return typeof message === 'string' ? ForeignPaths.clean({ text: message }) : undefined;
  }

  private static field(opts: { data: unknown; key: string }): unknown {
    return typeof opts.data === 'object' && opts.data !== null
      ? Reflect.get(opts.data, opts.key)
      : undefined;
  }
}
