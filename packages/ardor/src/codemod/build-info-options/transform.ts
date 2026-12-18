import type * as TS from 'typescript';

import type { ICodemodInput, ICodemodResult } from '../cli/command.ts';
import { CodemodSource, type ISourceEdit } from '../engine/source.ts';
import type { IFinding } from '../namespace/transform.ts';

const VITE_MODULE = '@venizia/ardor/vite';

const EXPORT_NAME = 'buildInfoFile';

const REMOVED_OPTIONS = new Set(['onUnresolved', 'frameworkScope']);

const NOT_LITERAL =
  'the options are not a plain object literal: delete onUnresolved and frameworkScope by hand';

/** Deletes `onUnresolved` and `frameworkScope` from the options of `buildInfoFile({ ... })`, which no longer reads them. */
export class BuildInfoOptionsTransform {
  static run(opts: ICodemodInput): ICodemodResult {
    const { ts, fileName, text } = opts;

    if (!text.includes(VITE_MODULE) || !text.includes(EXPORT_NAME)) {
      return { text, renamed: 0, findings: [] };
    }

    const sourceFile = CodemodSource.parse({ ts, fileName, text });
    const names = BuildInfoOptionsTransform.localNames({ ts, sourceFile });
    const edits: ISourceEdit[] = [];
    const findings: IFinding[] = [];

    const visit = (node: TS.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        if (names.has(node.expression.text) && node.arguments.length > 0) {
          BuildInfoOptionsTransform.visitCall({ ts, sourceFile, call: node, edits, findings });
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    return {
      text: CodemodSource.apply({ text, edits }),
      renamed: edits.length,
      findings: findings.sort((a, b) => {
        return a.line - b.line;
      }),
    };
  }

  /** The names the file imports `buildInfoFile` under from `@venizia/ardor/vite`. */
  private static localNames(opts: { ts: typeof TS; sourceFile: TS.SourceFile }): Set<string> {
    const { ts, sourceFile } = opts;
    const names = new Set<string>();

    for (const statement of sourceFile.statements) {
      const named = ts.isImportDeclaration(statement)
        ? statement.importClause?.namedBindings
        : undefined;

      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== VITE_MODULE ||
        named === undefined ||
        !ts.isNamedImports(named)
      ) {
        continue;
      }

      for (const element of named.elements) {
        if ((element.propertyName ?? element.name).text === EXPORT_NAME) {
          names.add(element.name.text);
        }
      }
    }

    return names;
  }

  private static visitCall(opts: {
    ts: typeof TS;
    sourceFile: TS.SourceFile;
    call: TS.CallExpression;
    edits: ISourceEdit[];
    findings: IFinding[];
  }): void {
    const { ts, sourceFile, call, edits, findings } = opts;
    const [argument] = call.arguments;

    if (argument === undefined) {
      return;
    }

    const literal = CodemodSource.unwrap({ ts, node: argument });

    if (!ts.isObjectLiteralExpression(literal)) {
      findings.push({
        line: CodemodSource.lineOf({ sourceFile, node: call }),
        name: EXPORT_NAME,
        reason: NOT_LITERAL,
      });

      return;
    }

    const { properties } = literal;

    properties.forEach((property, index) => {
      const isRemoved =
        (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
        REMOVED_OPTIONS.has(CodemodSource.nameOf({ ts, node: property.name }) ?? '');

      if (!isRemoved) {
        return;
      }

      const next = properties[index + 1];
      const start = property.getFullStart();
      const end = next === undefined ? property.getEnd() : next.getFullStart();

      edits.push({
        start,
        end: next === undefined ? BuildInfoOptionsTransform.afterComma({ sourceFile, end }) : end,
        text: '',
      });
    });
  }

  /** The end of a last property, taking its trailing comma along. */
  private static afterComma(opts: { sourceFile: TS.SourceFile; end: number }): number {
    return opts.sourceFile.text.charAt(opts.end) === ',' ? opts.end + 1 : opts.end;
  }
}
