import { SizeUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import {
  type IIPCSchema,
  IPCContract,
  IPCDescription,
  IPCScopeModes,
} from '../../../foreign/ipc/index.ts';
import { TestContract } from './ipc.fixture.ts';
import { schemaOf } from './ipc.helper.ts';

const isString = (value: unknown): value is string => {
  return typeof value === 'string';
};

const argsJsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: { scope: { type: 'string' } },
  required: ['scope'],
};

/** A schema that carries its own JSON Schema, the way zod 4 does through Standard JSON Schema. */
const withJsonSchema = (opts: {
  schema: IIPCSchema<string>;
  json: Record<string, unknown>;
}): IIPCSchema<string> => {
  const { schema, json } = opts;

  return {
    '~standard': {
      ...schema['~standard'],
      jsonSchema: {
        input: () => {
          return json;
        },
        output: () => {
          return json;
        },
      },
    },
  };
};

const plain = schemaOf({ check: isString });

const described = withJsonSchema({ schema: plain, json: argsJsonSchema });

const throwing: IIPCSchema<string> = {
  '~standard': {
    ...plain['~standard'],
    jsonSchema: {
      input: () => {
        throw new Error('not supported');
      },
      output: () => {
        throw new Error('not supported');
      },
    },
  },
};

const contractOf = (opts: { description?: string; command?: string; event?: string }) => {
  return () => {
    return IPCContract.define({
      contract: {
        version: '1',
        description: opts.description ?? 'a contract',
        commands: {
          GET: {
            command: 'test.get',
            description: opts.command ?? 'gets a value',
            response: { schema: plain },
          },
        },
        events: {
          CHANGED: {
            event: 'test.changed',
            description: opts.event ?? 'a value changed',
            schema: plain,
          },
        },
      },
    });
  };
};

describe('IPCContract.define', () => {
  test('refuses a blank description of the contract, a command or an event', () => {
    for (const blank of [{ description: '' }, { command: '  ' }, { event: '\n' }]) {
      expect(contractOf(blank)).toThrow('description');
    }
  });

  test('names what is blank', () => {
    expect(contractOf({ command: ' ' })).toThrow('command test.get');
    expect(contractOf({ event: ' ' })).toThrow('event test.changed');
  });

  test('answers the contract when every description is written', () => {
    expect(contractOf({})().version).toBe('1');
  });
});

describe('IPCContract.describe', () => {
  test('reads the JSON Schema of args, result and event data from the schemas', () => {
    const contract = IPCContract.define({
      contract: {
        version: '2',
        description: 'what the shell offers',
        commands: {
          GET: {
            command: 'shell.get',
            description: 'gets a value',
            request: { args: described },
            response: { schema: described },
            scope: { mode: IPCScopeModes.ALL, values: ['inventory.read', 'inventory.write'] },
          },
        },
        events: {
          CHANGED: { event: 'shell.changed', description: 'a value changed', schema: described },
        },
      },
    });

    expect(IPCContract.describe({ contract })).toEqual({
      version: '2',
      description: 'what the shell offers',
      commands: [
        {
          name: 'shell.get',
          description: 'gets a value',
          input: argsJsonSchema,
          output: argsJsonSchema,
          scope: { mode: 'all', values: ['inventory.read', 'inventory.write'] },
        },
      ],
      events: [{ name: 'shell.changed', description: 'a value changed', data: argsJsonSchema }],
    });
  });

  test('describes a schema without JSON Schema, or whose conversion throws, as true', () => {
    const contract = IPCContract.define({
      contract: {
        version: '1',
        description: 'a contract',
        commands: {
          GET: {
            command: 'test.get',
            description: 'gets a value',
            request: { args: plain },
            response: { schema: throwing },
          },
        },
        events: { CHANGED: { event: 'test.changed', description: 'changed', schema: plain } },
      },
    });

    const { commands, events } = IPCContract.describe({ contract });

    expect(commands[0]).toEqual({
      name: 'test.get',
      description: 'gets a value',
      input: true,
      output: true,
    });
    expect(events[0]?.data).toBe(true);
  });

  test('leaves out input for a command that takes no args and callers when none are set', () => {
    const { commands } = IPCContract.describe({ contract: TestContract });
    const ping = commands.find((entry) => {
      return entry.name === 'test.ping';
    });

    expect(ping).toBeDefined();
    expect(ping).not.toHaveProperty('input');
    expect(ping).not.toHaveProperty('callers');
  });

  test('throws on a blank description of a contract not made by define', () => {
    const contract = { ...TestContract, description: ' ' };

    expect(() => {
      return IPCContract.describe({ contract });
    }).toThrow('the contract');
  });

  test('answers plain JSON: nothing is lost by a round trip', () => {
    const description = IPCContract.describe({ contract: TestContract });

    expect(JSON.parse(JSON.stringify(description))).toEqual(description);
  });
});

describe('IPCContract.describe with zod', () => {
  const Args = z.object({ sku: z.string() });
  const Result = z.object({ sku: z.string(), count: z.number() });
  const Selected = z.object({ sku: z.string() });
  const Opaque = z.custom<() => void>();

  const contract = IPCContract.define({
    contract: {
      version: '1',
      description: 'what the inventory app serves',
      commands: {
        COUNT: {
          command: 'inventory.count',
          description: 'counts the items of a sku',
          request: { args: Args },
          response: { schema: Result },
        },
        OPAQUE: {
          command: 'inventory.opaque',
          description: 'takes and answers what JSON Schema cannot write',
          request: { args: Opaque },
          response: { schema: Opaque },
        },
      },
      events: {
        SELECTED: {
          event: 'inventory.selected',
          description: 'an item was picked',
          schema: Selected,
        },
      },
    },
  });

  const { commands, events } = IPCContract.describe({ contract });

  test('writes args, result and event data as zod writes them', () => {
    expect(commands[0]).toMatchObject({
      input: z.toJSONSchema(Args, { io: 'input' }),
      output: z.toJSONSchema(Result, { io: 'output' }),
    });
    expect(events[0]?.data).toEqual(z.toJSONSchema(Selected, { io: 'output' }));
  });

  test('writes a type zod cannot turn into JSON Schema as true', () => {
    expect(commands[1]).toMatchObject({ input: true, output: true });
  });
});

describe('IPCDescription.parse', () => {
  const valid = IPCContract.describe({ contract: TestContract });

  test('keeps the known fields, as a new object', () => {
    const parsed = IPCDescription.parse({ value: { ...valid, secret: 'x' } });

    expect(parsed).toEqual(valid);
    expect(parsed).not.toBe(valid);
  });

  test('reads a description of 70 000 characters by default', () => {
    expect(() => {
      return IPCDescription.parse({ value: { ...valid, description: 'x'.repeat(70_000) } });
    }).not.toThrow();
  });

  test('refuses a text over the default of 1 MiB and one over maxSize, with 422', () => {
    const large = { ...valid, description: 'x'.repeat(1_048_576) };
    const small = { ...valid, description: 'x'.repeat(2_000) };

    expect(() => {
      return IPCDescription.parse({ value: large });
    }).toThrow(expect.objectContaining({ statusCode: 422 }));
    expect(() => {
      return IPCDescription.parse({
        value: small,
        maxSize: { value: 1, unit: SizeUnits.KILOBYTE },
      });
    }).toThrow(expect.objectContaining({ statusCode: 422 }));
  });

  test('counts bytes, not characters', () => {
    const wide = { ...valid, description: 'é'.repeat(600) };

    expect(() => {
      return IPCDescription.parse({ value: wide, maxSize: { value: 1, unit: SizeUnits.KILOBYTE } });
    }).toThrow(expect.objectContaining({ statusCode: 422 }));
  });

  test('refuses a text longer than maxSize without needing its bytes', () => {
    const long = { ...valid, description: 'x'.repeat(5_000) };

    expect(() => {
      return IPCDescription.parse({ value: long, maxSize: { value: 1, unit: SizeUnits.KILOBYTE } });
    }).toThrow(expect.objectContaining({ statusCode: 422 }));
  });

  test('refuses a value that is not JSON', () => {
    const cycle: Record<string, unknown> = { ...valid };

    cycle.self = cycle;
    expect(() => {
      return IPCDescription.parse({ value: cycle });
    }).toThrow(expect.objectContaining({ statusCode: 422 }));
    expect(() => {
      return IPCDescription.parse({ value: undefined });
    }).toThrow(expect.objectContaining({ statusCode: 422 }));
  });
});
