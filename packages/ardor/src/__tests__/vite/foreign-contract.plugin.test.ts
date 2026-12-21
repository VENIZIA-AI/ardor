import { foreignContract } from '#src/vite/foreign-contract.plugin';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { IPCContract } from '../../foreign/ipc/index.ts';
import { schemaOf } from '../foreign/ipc/ipc.helper.ts';
import { makeScratch, removeScratch } from './fixture.ts';

const TIMEOUT = 60_000;

const isString = (value: unknown): value is string => {
  return typeof value === 'string';
};

const text = schemaOf({ check: isString });

const contract = IPCContract.define({
  contract: {
    version: '3',
    description: 'what the shop serves',
    commands: {
      COUNT: {
        command: 'shop.count',
        description: 'counts items',
        request: { args: text },
        response: { schema: text },
        authorize: { remotes: ['host'] },
      },
    },
    events: { SOLD: { event: 'shop.sold', description: 'an item was sold', schema: text } },
  },
});

let root = '';

beforeAll(() => {
  root = makeScratch({ prefix: 'foreign-contract-' });
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'main.js'), "console.log('app');\n");
});

afterAll(() => {
  removeScratch({ root });
});

const assets = async (opts: { plugin: ReturnType<typeof foreignContract> }) => {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [opts.plugin],
    build: { write: false, rolldownOptions: { input: 'src/main.js' } },
  });
  const outputs = Array.isArray(result) ? result : [result];

  return outputs
    .flatMap((output) => {
      return 'output' in output ? output.output : [];
    })
    .flatMap((chunk) => {
      return chunk.type === 'asset'
        ? [{ fileName: chunk.fileName, source: String(chunk.source) }]
        : [];
    });
};

describe('foreignContract in real Vite', () => {
  test(
    'writes foreign-contract.json: IPCContract.describe of the contract, without callers',
    async () => {
      const files = await assets({ plugin: foreignContract({ contract }) });
      const file = files.find((entry) => {
        return entry.fileName === 'foreign-contract.json';
      });

      expect(file).toBeDefined();
      const { commands, ...rest } = IPCContract.describe({ contract });

      expect(commands[0]?.callers).toEqual(['host']);
      expect(JSON.parse(file?.source ?? '')).toEqual(
        JSON.parse(
          JSON.stringify({
            ...rest,
            commands: commands.map(({ callers: _callers, ...entry }) => {
              return entry;
            }),
          }),
        ),
      );
      expect(file?.source).not.toContain('callers');
    },
    TIMEOUT,
  );

  test('refuses a contract with a blank description when the plugin is made', () => {
    expect(() => {
      return foreignContract({ contract: { ...contract, description: ' ' } });
    }).toThrow('the contract');
  });
});
