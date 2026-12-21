import { afterEach, describe, expect, test } from 'bun:test';
import {
  BaseIPCGrantProvider,
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCCommandContext,
  type IIPCGrantProvider,
  type IIPCRequest,
  type IIPCScope,
  type IIPCServer,
  IPCChannel,
  IPCCloseReasons,
  IPCContract,
  IPCDescription,
  IPCErrorCodes,
  IPCGrantRules,
  IPCScopeModes,
  IPCServer,
  IPCVias,
} from '../../../foreign/ipc/index.ts';
import { TestCommands } from './ipc.fixture.ts';
import { expectIPCError, schemaOf } from './ipc.helper.ts';

const opened: IIPCChannel[] = [];

const closers: IIPCServer[] = [];

afterEach(() => {
  for (const channel of opened) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  for (const server of closers) {
    server.close();
  }

  opened.length = 0;
  closers.length = 0;
});

/** The shell serves PING with `scope`; the caller is named `caller` on the shell, whose grants come from `grants`. */
const open = (opts: { scope?: IIPCScope; grants?: IIPCGrantProvider; seen?: IIPCRequest[] }) => {
  const { parent, child } = DirectIPCTransport.pair();

  const handler = ({ req }: IIPCCommandContext): boolean => {
    opts.seen?.push(req);

    return true;
  };

  const server = new IPCServer({
    grants: opts.grants,
    sources: [
      {
        commands: new Map([
          [TestCommands.PING, { command: TestCommands.PING, scope: opts.scope, handler }],
        ]),
        events: new Map(),
      },
    ],
  });
  const caller = new IPCChannel({ remote: 'host', transport: child });

  server.connect({ remote: 'caller', transport: parent });
  opened.push(caller);
  closers.push(server);

  return { server, caller };
};

const forbidden = (task: Promise<unknown>): Promise<void> => {
  return expectIPCError({ task, statusCode: 403, code: IPCErrorCodes.COMMAND_FORBIDDEN });
};

const grantsOf = (...scope: string[]): IPCGrantRules => {
  return new IPCGrantRules({ rules: [{ from: 'caller', to: 'host', scope }] });
};

describe('command scope', () => {
  test('ANY (the default) serves a caller granted one of the values and refuses another', async () => {
    const scope: IIPCScope = { values: ['a', 'b'] };
    const granted = open({ scope, grants: grantsOf('b') });
    const other = open({ scope, grants: grantsOf('c') });

    const result = await granted.caller.invoke({ command: TestCommands.PING });
    expect(result).toBe(true);
    await forbidden(other.caller.invoke({ command: TestCommands.PING }));
  });

  test('ALL refuses a caller that holds only some of the values', async () => {
    const scope: IIPCScope = { mode: IPCScopeModes.ALL, values: ['a', 'b'] };
    const some = open({ scope, grants: grantsOf('a') });
    const every = open({ scope, grants: grantsOf('a', 'b', 'extra') });

    await forbidden(some.caller.invoke({ command: TestCommands.PING }));
    const result2 = await every.caller.invoke({ command: TestCommands.PING });
    expect(result2).toBe(true);
  });

  test('without a grant provider a scoped command is refused and an unscoped one is served', async () => {
    const scoped = open({ scope: { values: ['a'] } });
    const free = open({});

    await forbidden(scoped.caller.invoke({ command: TestCommands.PING }));
    const result3 = await free.caller.invoke({ command: TestCommands.PING });
    expect(result3).toBe(true);
  });

  test('the provider is asked on every scoped call: a revoked grant is refused at once', async () => {
    let held = ['a'];
    let asked = 0;

    class Live extends BaseIPCGrantProvider {
      resolve(): readonly string[] {
        asked += 1;

        return held;
      }
    }

    const { caller } = open({ scope: { values: ['a'] }, grants: new Live() });

    const result4 = await caller.invoke({ command: TestCommands.PING });
    expect(result4).toBe(true);
    held = [];
    await forbidden(caller.invoke({ command: TestCommands.PING }));
    expect(asked).toBe(2);
  });

  test('a provider that throws answers 500 and never opens the command', async () => {
    class Broken extends BaseIPCGrantProvider {
      resolve(): readonly string[] {
        throw new Error('store down');
      }
    }

    const { caller } = open({ scope: { values: ['a'] }, grants: new Broken() });

    await expectIPCError({
      task: caller.invoke({ command: TestCommands.PING }),
      statusCode: 500,
      code: IPCErrorCodes.HANDLER_FAILED,
    });
  });
});

describe('handler context', () => {
  test('req names the call: command, from, to, via, id, time and signal', async () => {
    const seen: IIPCRequest[] = [];
    const { caller } = open({ seen });
    const before = Date.now();

    await caller.invoke({ command: TestCommands.PING, args: { n: 1 } });

    const [req] = seen;

    expect(req).toMatchObject({
      command: TestCommands.PING,
      from: 'caller',
      to: 'host',
      via: IPCVias.HOST,
      scope: [],
    });
    expect(typeof req?.id).toBe('string');
    expect(req?.requestedAt).toBeGreaterThanOrEqual(before);
    expect(req?.signal.aborted).toBe(false);
    expect(req?.valid('args')).toEqual({ n: 1 });
  });

  test('on a remote end `to` is the name the host gave it', async () => {
    const { parent, child } = DirectIPCTransport.pair();
    const seen: IIPCRequest[] = [];
    const remote = new IPCChannel({ remote: 'host', name: 'inventory', transport: child });
    const host = new IPCChannel({ remote: 'inventory', transport: parent });

    opened.push(remote, host);
    remote.handle({
      command: TestCommands.PING,
      handler: ({ req }: IIPCCommandContext) => {
        seen.push(req);

        return true;
      },
    });
    await host.invoke({ command: TestCommands.PING });

    expect(seen[0]).toMatchObject({ from: 'host', to: 'inventory' });
  });

  test('req.scope is what the caller holds here, kept to the scopes some command uses', async () => {
    const seen: IIPCRequest[] = [];
    const { caller } = open({
      scope: { values: ['a'] },
      grants: grantsOf('a', 'nobody-uses-this'),
      seen,
    });

    await caller.invoke({ command: TestCommands.PING });

    expect(seen[0]?.scope).toEqual(['a']);
  });
});

describe('scope in a contract', () => {
  const contractWith = (scope: IIPCScope) => {
    return () => {
      return IPCContract.define({
        contract: {
          version: '1',
          description: 'a contract',
          commands: {
            GET: {
              command: 'test.get',
              description: 'gets',
              scope,
              response: {
                schema: schemaOf({
                  check: (v): v is boolean => {
                    return typeof v === 'boolean';
                  },
                }),
              },
            },
          },
          events: {},
        },
      });
    };
  };

  test('define refuses empty values and a blank value with 422', () => {
    expect(contractWith({ values: [] })).toThrow('scope.values');
    expect(contractWith({ values: ['a', '  '] })).toThrow('scope.values');
    expect(contractWith({ values: ['a'] })().commands.GET.scope).toEqual({ values: ['a'] });
  });

  test('describe writes scope with its mode, and parse reads it back', () => {
    const contract = contractWith({ mode: IPCScopeModes.ALL, values: ['a', 'b'] })();
    const description = IPCContract.describe({ contract });

    expect(description.commands[0]?.scope).toEqual({ mode: 'all', values: ['a', 'b'] });
    expect(IPCDescription.parse({ value: description })).toEqual(description);
  });

  test('parse refuses a scope with no values, a blank value or an unknown mode', () => {
    const base = IPCContract.describe({ contract: contractWith({ values: ['a'] })() });
    const [command] = base.commands;

    for (const scope of [
      { mode: 'any', values: [] },
      { mode: 'any', values: ['a', ''] },
      { mode: 'some', values: ['a'] },
      { values: ['a'] },
    ]) {
      expect(() => {
        return IPCDescription.parse({ value: { ...base, commands: [{ ...command, scope }] } });
      }).toThrow('wrong shape');
    }
  });
});

describe('IPCGrantRules', () => {
  test('matches from and to exactly, joins the rules that match and has no wildcard', () => {
    const rules = new IPCGrantRules({
      rules: [
        { from: 'shop', to: 'host', scope: ['a'] },
        { from: 'shop', to: 'host', scope: ['a', 'b'] },
        { from: 'shop', to: 'inventory', scope: ['c'] },
        { from: '*', to: 'host', scope: ['d'] },
      ],
    });

    expect(rules.resolve({ from: 'shop', to: 'host' })).toEqual(['a', 'b']);
    expect(rules.resolve({ from: 'other', to: 'host' })).toEqual([]);
    expect(rules.resolve({ from: 'shop', to: 'billing' })).toEqual([]);
  });

  test('refuses a rule with a blank name or scope value', () => {
    for (const rule of [
      { from: '', to: 'host', scope: ['a'] },
      { from: 'shop', to: ' ', scope: ['a'] },
      { from: 'shop', to: 'host', scope: ['  '] },
    ]) {
      expect(() => {
        return new IPCGrantRules({ rules: [rule] });
      }).toThrow('blank');
    }
  });
});
