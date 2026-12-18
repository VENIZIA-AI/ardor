import { describe, expect, test } from 'bun:test';

import * as umbrella from '#src/index';
import { Ardor } from '#src/index';
import {
  ClassRenames,
  FunctionRenames,
  HookRenames,
  LoggerRenames,
  MemberRenames,
} from '#src/codemod/namespace/renames';

const exported: Record<string, unknown> = umbrella;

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

describe('the logger names the codemod moves are gone', () => {
  test('Logger and the names that moved to ignis core are no longer exported', () => {
    expect(exported.Logger).toBeUndefined();

    for (const name of LoggerRenames.MOVED) {
      expect(exported[name], `${name} is still exported`).toBeUndefined();
    }
  });
});
