import { describe, expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

import * as umbrella from '#src/index';
import * as repository from '#src/repository/index';
import { Ardor } from '#src/index';
import {
  ClassRenames,
  FunctionRenames,
  HookRenames,
  LoggerRenames,
  MemberRenames,
  TypeExportRenames,
} from '#src/codemod/namespace/renames';

const exported: Record<string, unknown> = { ...umbrella, ...repository };

const memberOf = (opts: { owner: unknown; member: string }): unknown => {
  const { owner, member } = opts;

  return typeof owner === 'function' ? Reflect.get(owner, member) : undefined;
};

// OptionRenames has no table check here: its rows are constructor options, which only reading the .d.ts can confirm.
// The codemod is the only upgrade path for a removed name: these tests keep its tables true to the
// packages, so a name removed or renamed without a table row (or the reverse) fails here.
describe('the codemod tables match the packages', () => {
  test('every function the codemod moves is gone, and its class member exists', () => {
    const targetEntries = Object.entries(FunctionRenames.TARGETS);

    for (const [name, target] of targetEntries) {
      expect(exported[name], `${name} is still exported`).toBeUndefined();

      const owner = exported[target.owner] as Record<string, unknown> | undefined;

      expect(typeof owner?.[target.member], `${target.owner}.${target.member}`).toBe('function');
    }
  });

  test('every class the codemod renames is gone under its old name and exported under its new one', () => {
    const targetEntries = Object.entries(ClassRenames.TARGETS);

    for (const [name, next] of targetEntries) {
      expect(exported[name], `${name} is still exported`).toBeUndefined();
      expect(typeof exported[next], next).toBe('function');
    }
  });

  test('every member the codemod renames is gone under its old name and a function under its new one', () => {
    const ownerEntries = Object.entries(MemberRenames.TARGETS);

    for (const [owner, members] of ownerEntries) {
      const memberEntries = Object.entries(members);

      for (const [member, next] of memberEntries) {
        expect(memberOf({ owner: exported[owner], member }), `${owner}.${member}`).toBeUndefined();
        expect(typeof memberOf({ owner: exported[owner], member: next }), `${owner}.${next}`).toBe(
          'function',
        );
      }
    }
  });

  test('the hooks the codemod moves are exactly the hooks Ardor holds', () => {
    expect([...HookRenames.NAMES].sort()).toEqual(Object.keys(Ardor).sort());
  });

  test('the removed constants are gone from their classes', () => {
    const app = exported.App as Record<string, unknown>;

    expect(app.DEFAULT_LOCALE).toBeUndefined();
    expect(exported.HeaderConstants).toBeUndefined();
    expect(exported.isEditableTarget).toBeUndefined();
    expect(exported.useSizer).toBeUndefined();
    expect(exported.useInjectableContainer).toBeUndefined();
    expect(exported.ISendResponse).toBeUndefined();
  });
});

const SURFACE = join(
  import.meta.dir,
  '../../../../../../.agents/knowledge/reference/public-surface.md',
);

/** The IGNIS rename table of the installed @venizia/dev-configs: the package does not export it, so the file is read. */
const ignisRows = async (): Promise<Array<{ oldName: string; newName: string }>> => {
  const file = join(
    dirname(require.resolve('@venizia/dev-configs/package.json')),
    'dist/cli/codemod/class-renames.js',
  );
  const table: { ClassRenameTable: { ROWS: Array<{ oldName: string; newName: string }> } } =
    await import(file);

  return table.ClassRenameTable.ROWS;
};

describe('the IGNIS names ARDOR re-exports', () => {
  test('every renamed IGNIS name that ARDOR exports has a row, so the codemod rewrites it at an ARDOR import', async () => {
    const surface = await Bun.file(SURFACE).text();
    const names = new Set(
      [...surface.matchAll(/^- `([^`]+)` /gm)].map((match) => {
        return match[1];
      }),
    );
    const result = await ignisRows();
    const missing = result
      .filter((row) => {
        return names.has(row.newName);
      })
      .filter((row) => {
        const found =
          ClassRenames.find({ name: row.oldName }) ?? TypeExportRenames.find({ name: row.oldName });

        return found !== row.newName;
      })
      .map((row) => {
        return `${row.oldName} -> ${row.newName}`;
      });

    expect(missing).toEqual([]);
  });

  test('every type the codemod renames is exported under its new name and not under the old one', async () => {
    const surface = await Bun.file(SURFACE).text();

    const entries = Object.entries(TypeExportRenames.TARGETS);

    for (const [name, next] of entries) {
      expect(surface, next).toContain(`- \`${next}\` `);
      expect(surface, name).not.toContain(`- \`${name}\` `);
    }
  });
});

describe('the logger names the codemod moves are gone', () => {
  test('Logger and the names that moved to ignis core are no longer exported', () => {
    expect(exported.Logger).toBeUndefined();

    for (const name of LoggerRenames.MOVED) {
      expect(exported[name], `${name} is still exported`).toBeUndefined();
    }
  });
});
