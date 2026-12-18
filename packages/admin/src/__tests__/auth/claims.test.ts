import { describe, expect, spyOn, test } from 'bun:test';
import { BaseHelper, type ILogger, LoggerFactory, LogLevels } from '@venizia/ignis-helpers/core';

import { DefaultAuthProvider } from '#src/auth/provider';

interface IClaimsReader {
  logger: ILogger;
  decodeJwtClaims(opts: { jwt: string }): Record<string, unknown> | undefined;
}

const scope = 'auth-claims-test';

/** The provider without its container: `decodeJwtClaims` reads nothing but its input and its logger. */
const createReader = (): IClaimsReader => {
  const reader = Object.create(DefaultAuthProvider.prototype) as IClaimsReader;
  reader.logger = new BaseHelper({ scope }).logger;

  return reader;
};

const encode = (value: string): string => {
  return btoa(value).replace(/=+$/, '');
};

const logsOf = (run: () => unknown): string => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => {
    return spyOn(console, method).mockImplementation(() => {
      return undefined;
    });
  });

  try {
    // The failure is logged at debug level, which is off unless the application turns it on.
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- LoggerFactory.use sets a level; it is not a React hook
    LoggerFactory.use({ level: LogLevels.DEBUG });
    run();

    return JSON.stringify(
      spies.flatMap((spy) => {
        return spy.mock.calls;
      }),
    );
  } finally {
    LoggerFactory.reset();

    for (const spy of spies) {
      spy.mockRestore();
    }
  }
};

describe('DefaultAuthProvider.decodeJwtClaims', () => {
  test('reads the claims of a JWT', () => {
    const jwt = `header.${encode(JSON.stringify({ sub: 'u1', roles: ['admin'] }))}.signature`;

    expect(createReader().decodeJwtClaims({ jwt })).toEqual({ sub: 'u1', roles: ['admin'] });
  });

  test('a payload that is not base64 gives no claims and the failure is logged by name', () => {
    let claims: unknown = 'unset';

    const logged = logsOf(() => {
      claims = createReader().decodeJwtClaims({ jwt: 'header.@@@@.signature' });
    });

    expect(claims).toBeUndefined();
    expect(logged).toContain('decodeJwtClaims');
    expect(logged).toContain('InvalidCharacterError');
  });

  test('a payload that is not JSON gives no claims, and the log never quotes the payload', () => {
    let claims: unknown = 'unset';

    const logged = logsOf(() => {
      claims = createReader().decodeJwtClaims({ jwt: `header.${encode('secretclaims')}.sig` });
    });

    expect(claims).toBeUndefined();
    expect(logged).toContain('decodeJwtClaims');
    expect(logged).not.toContain('secretclaims');
    expect(logged).not.toContain(encode('secretclaims'));
  });
});
