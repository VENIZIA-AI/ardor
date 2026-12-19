import type * as TS from 'typescript';

import type { ICodemodInput, ICodemodResult } from '../cli/command.ts';
import { CodemodSource, type ISourceEdit } from '../engine/source.ts';
import { HookDurations } from './renames.ts';
import { type IFinding, NamespaceTransform, type TTypeScript } from './transform.ts';

const UNITS_MODULE = '@venizia/ignis-helpers/common';

const UNITS_MODULES = new Set([UNITS_MODULE, '@venizia/ignis-helpers']);

const UNITS_NAME = 'DurationUnits';

const NAMESPACE_OWNER = 'Ardor';

/**
 * Rewrites the duration options of four hooks from a number of milliseconds to `{ value, unit }`:
 * `resetMs` and `writeDelayMs` take the new names `reset` and `writeDelay` (any value was
 * milliseconds), `delay` and `interval` change only when the value is a number, since any other
 * value may already be a duration. A call with the options in a variable, and a value that is not
 * a number under a name that did not change, are listed and left alone.
 */
export class DurationTransform {
  static run(opts: ICodemodInput): ICodemodResult {
    const { ts, fileName, text } = opts;

    if (!text.includes('@venizia/ardor')) {
      return { text, renamed: 0, findings: [] };
    }

    const sourceFile = CodemodSource.parse({ ts, fileName, text });
    const imports = CodemodSource.ardorImports({ ts, sourceFile });
    const hooks = new Map<string, string>();
    const namespaces = new Set<string>();

    for (const entry of imports) {
      if (entry.imported === NAMESPACE_OWNER) {
        namespaces.add(entry.local);
      } else if (HookDurations.isHook({ name: entry.imported })) {
        hooks.set(entry.local, entry.imported);
      }
    }

    if (hooks.size === 0 && namespaces.size === 0) {
      return { text, renamed: 0, findings: [] };
    }

    const bindings = NamespaceTransform.collectBindings({ ts, sourceFile });

    const locals = [...hooks.keys(), ...namespaces];

    for (const local of locals) {
      if (bindings.declared.has(local)) {
        hooks.delete(local);
        namespaces.delete(local);
      }
    }

    const holder = bindings.imported.get(UNITS_NAME);
    const isUnitsTaken =
      (holder !== undefined && !UNITS_MODULES.has(holder.module)) ||
      (holder === undefined && bindings.declared.has(UNITS_NAME));
    const isUnitsTypeOnly =
      holder !== undefined && UNITS_MODULES.has(holder.module) && holder.typeOnly;
    const edits: ISourceEdit[] = [];
    const findings: IFinding[] = [];

    const visit = (node: TS.Node): void => {
      const hook = ts.isCallExpression(node)
        ? DurationTransform.hookOf({ ts, node, hooks, namespaces })
        : undefined;

      if (hook && ts.isCallExpression(node)) {
        edits.push(
          ...DurationTransform.callEdits({
            ts,
            sourceFile,
            hook,
            call: node,
            findings,
            isUnitsTaken,
            isUnitsTypeOnly,
          }),
        );
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    const outer = edits.filter((edit) => {
      const container = edits.find((other) => {
        return (
          other !== edit &&
          other.start <= edit.start &&
          edit.end <= other.end &&
          (other.start !== edit.start || other.end !== edit.end)
        );
      });

      if (container) {
        findings.push({
          line: sourceFile.getLineAndCharacterOfPosition(edit.start).line + 1,
          name: 'duration',
          reason:
            'a hook call inside the option of another hook call: run the codemod again for it',
        });
      }

      return container === undefined;
    });

    edits.length = 0;
    edits.push(...outer);

    if (edits.length === 0) {
      return { text, renamed: 0, findings };
    }

    const renamed = edits.length;

    edits.push(
      ...DurationTransform.importEdits({
        ts,
        sourceFile,
        hasUnits: holder !== undefined && UNITS_MODULES.has(holder.module),
      }),
    );

    return { text: CodemodSource.apply({ text, edits }), renamed, findings };
  }

  private static hookOf(opts: {
    ts: TTypeScript;
    node: TS.CallExpression;
    hooks: Map<string, string>;
    namespaces: Set<string>;
  }): string | undefined {
    const { ts, node, hooks, namespaces } = opts;
    const callee = node.expression;

    if (ts.isIdentifier(callee)) {
      return hooks.get(callee.text);
    }

    const isMember =
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      namespaces.has(callee.expression.text) &&
      HookDurations.isHook({ name: callee.name.text });

    return isMember && ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
  }

  private static callEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    hook: string;
    call: TS.CallExpression;
    findings: IFinding[];
    isUnitsTaken: boolean;
    isUnitsTypeOnly: boolean;
  }): ISourceEdit[] {
    const { ts, sourceFile, hook, call, findings, isUnitsTaken, isUnitsTypeOnly } = opts;
    const argument = call.arguments[0];
    const option = HookDurations.optionOf({ hook });

    if (!option || !argument) {
      return [];
    }

    if (!ts.isObjectLiteralExpression(argument)) {
      findings.push({
        line: CodemodSource.lineOf({ sourceFile, node: call }),
        name: hook,
        reason: `the options are not an object literal here: rename ${option.oldName} by hand and pass { value, unit } as ${option.newName}`,
      });

      return [];
    }

    const edits: ISourceEdit[] = [];

    for (const property of argument.properties) {
      if (ts.isSpreadAssignment(property)) {
        findings.push({
          line: CodemodSource.lineOf({ sourceFile, node: property }),
          name: option.oldName,
          reason: `a spread in the options of ${hook} may hold ${option.oldName}: rename it by hand if it does`,
        });
        continue;
      }

      const edit = DurationTransform.propertyEdit({ ts, sourceFile, hook, property, findings });

      if (edit && isUnitsTypeOnly) {
        findings.push({
          line: CodemodSource.lineOf({ sourceFile, node: property }),
          name: UNITS_NAME,
          reason: `"${UNITS_NAME}" is imported type-only in this file: import it as a value from ${UNITS_MODULE} and write ${option.newName} by hand`,
        });
      } else if (edit && isUnitsTaken) {
        findings.push({
          line: CodemodSource.lineOf({ sourceFile, node: property }),
          name: UNITS_NAME,
          reason: `"${UNITS_NAME}" is already taken in this file by something else: import it from ${UNITS_MODULE} under another name and write ${option.newName} by hand`,
        });
      } else if (edit) {
        edits.push(edit);
      }
    }

    return edits;
  }

  private static propertyEdit(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    hook: string;
    property: TS.ObjectLiteralElementLike;
    findings: IFinding[];
  }): ISourceEdit | undefined {
    const { ts, sourceFile, hook, property, findings } = opts;
    const option = HookDurations.optionOf({ hook });
    const isAssignment = ts.isPropertyAssignment(property);

    if (!option || !(isAssignment || ts.isShorthandPropertyAssignment(property))) {
      return undefined;
    }

    const key = CodemodSource.nameOf({ ts, node: property.name });

    if (key !== option.oldName) {
      return undefined;
    }

    const value = isAssignment ? property.initializer : property.name;
    const isRenamed = option.oldName !== option.newName;

    if (DurationTransform.mayBeEmpty({ ts, node: value })) {
      findings.push({
        line: CodemodSource.lineOf({ sourceFile, node: property }),
        name: option.oldName,
        reason: `${hook} ${option.oldName} may be undefined or null here: write ${option.newName} as { value, unit: DurationUnits.MILLISECOND } when it is set, and leave it out when it is not`,
      });

      return undefined;
    }

    if (!isRenamed && ts.isObjectLiteralExpression(value)) {
      return undefined;
    }

    if (!isRenamed && !DurationTransform.isNumber({ ts, node: value })) {
      findings.push({
        line: CodemodSource.lineOf({ sourceFile, node: property }),
        name: option.oldName,
        reason: `${hook} ${option.oldName} is not a number here, so it may already be a duration: if it still counts milliseconds, pass { value, unit: DurationUnits.MILLISECOND }`,
      });

      return undefined;
    }

    return {
      start: property.getStart(sourceFile),
      end: property.getEnd(),
      text: `${option.newName}: { value: ${value.getText(sourceFile)}, unit: ${UNITS_NAME}.MILLISECOND }`,
    };
  }

  private static mayBeEmpty(opts: { ts: TTypeScript; node: TS.Node }): boolean {
    const { ts, node } = opts;

    if (
      node.kind === ts.SyntaxKind.NullKeyword ||
      (ts.isIdentifier(node) && node.text === 'undefined')
    ) {
      return true;
    }

    return (
      ts.forEachChild(node, (child) => {
        return DurationTransform.mayBeEmpty({ ts, node: child }) || undefined;
      }) ?? false
    );
  }

  private static isNumber(opts: { ts: TTypeScript; node: TS.Expression }): boolean {
    const { ts } = opts;
    const node = CodemodSource.unwrap(opts);

    if (ts.isNumericLiteral(node)) {
      return true;
    }

    if (ts.isPrefixUnaryExpression(node)) {
      return DurationTransform.isNumber({ ts, node: node.operand });
    }

    return (
      ts.isBinaryExpression(node) &&
      DurationTransform.isNumber({ ts, node: node.left }) &&
      DurationTransform.isNumber({ ts, node: node.right })
    );
  }

  private static importEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    hasUnits: boolean;
  }): ISourceEdit[] {
    const { ts, sourceFile, hasUnits } = opts;

    if (hasUnits) {
      return [];
    }

    const imports = sourceFile.statements.filter(ts.isImportDeclaration);
    const own = imports.find((statement) => {
      const named = statement.importClause?.namedBindings;

      return (
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === UNITS_MODULE &&
        !CodemodSource.isTypeOnlyClause({ ts, clause: statement.importClause }) &&
        named !== undefined &&
        ts.isNamedImports(named) &&
        named.elements.length > 0
      );
    });
    const named = own?.importClause?.namedBindings;

    if (named && ts.isNamedImports(named)) {
      const first = named.elements[0];

      return first
        ? [
            {
              start: first.getStart(sourceFile),
              end: first.getStart(sourceFile),
              text: `${UNITS_NAME}, `,
            },
          ]
        : [];
    }

    const last = imports.at(-1);

    return last
      ? [
          {
            start: last.getEnd(),
            end: last.getEnd(),
            text: `\nimport { ${UNITS_NAME} } from '${UNITS_MODULE}';`,
          },
        ]
      : [];
  }
}
