import type * as TS from 'typescript';

import type { ICodemodInput, ICodemodResult } from '../cli/command';
import { CodemodSource, type ISourceEdit } from '../engine/source';
import { MemberRenames } from './renames';
import { type IFinding, NamespaceTransform, type TTypeScript } from './transform';

/** What a name of the removed kernel utilities stands for: a class and, for a bare function, its member. */
interface IUtilityName {
  owner: string;
  member?: string;
}

/** One name the file imports that this codemod rewrites. */
interface IEntry extends IUtilityName {
  specifier: TS.ImportSpecifier;
  declaration: TS.ImportDeclaration;
  local: string;
}

/** What one use of an entry becomes; `edit` is absent when the text stays and only the import changes. */
interface IUse {
  entry: IEntry;
  edit?: ISourceEdit;
}

/**
 * Rewrites the removed `ValueUtility`, `BrowserUtility` and `FileUtility` of `@venizia/ardor` (and the bare
 * names they replaced) in source text: `ValueUtility.isDefined(x)` becomes `x != null`,
 * `ValueUtility.isString(x)` becomes `typeof x === 'string'`, `BrowserUtility.isBrowser()` becomes
 * `typeof window !== 'undefined'`, and `FileUtility` becomes `BrowserFile`. A use that is not a call, `isNumber`
 * and `FileUtility.REVOKE_DELAY_MS` are listed in `findings` and left.
 */
export class KernelUtilitiesTransform {
  static readonly OWNERS = new Set(['ValueUtility', 'BrowserUtility', 'FileUtility']);

  static readonly BARE: Readonly<Record<string, IUtilityName>> = {
    isDefined: { owner: 'ValueUtility', member: 'isDefined' },
    isString: { owner: 'ValueUtility', member: 'isString' },
    isNumber: { owner: 'ValueUtility', member: 'isNumber' },
    isBrowser: { owner: 'BrowserUtility', member: 'isBrowser' },
    toDataUrl: { owner: 'FileUtility', member: 'toDataURL' },
  };

  static readonly FILE_OWNER = 'FileUtility';
  static readonly FILE_REPLACEMENT = 'BrowserFile';

  /** A call nested in the argument of another is rewritten first, the outer one in the next round. */
  static readonly MAX_ROUNDS = 8;

  static run(opts: ICodemodInput): ICodemodResult {
    const { ts, fileName } = opts;
    let { text } = opts;
    let renamed = 0;
    let findings: IFinding[] = [];

    if (!text.includes('@venizia/ardor')) {
      return { text, renamed, findings };
    }

    for (let round = 0; round < KernelUtilitiesTransform.MAX_ROUNDS; round++) {
      const step = KernelUtilitiesTransform.pass({ ts, fileName, text });

      if (round === 0) {
        findings = step.findings;
      }

      if (step.edits.length === 0) {
        break;
      }

      text = CodemodSource.apply({ text, edits: step.edits });
      renamed += step.renamed;
    }

    return { text, renamed, findings };
  }

  private static pass(opts: { ts: TTypeScript; fileName: string; text: string }): {
    edits: ISourceEdit[];
    renamed: number;
    findings: IFinding[];
  } {
    const { ts, fileName, text } = opts;
    const sourceFile = CodemodSource.parse({ ts, fileName, text });
    const findings: IFinding[] = [];
    const none = { edits: [], renamed: 0, findings };
    const entries = KernelUtilitiesTransform.collectEntries({ ts, sourceFile });

    if (entries.length === 0) {
      return none;
    }

    const bindings = NamespaceTransform.collectBindings({ ts, sourceFile });
    const taken = KernelUtilitiesTransform.isReplacementTaken({ bindings });
    const byLocal = new Map<string, IEntry>();

    for (const entry of entries) {
      const line = CodemodSource.lineOf({ sourceFile, node: entry.specifier });
      const needsFile = entry.owner === KernelUtilitiesTransform.FILE_OWNER;

      if (bindings.declared.has(entry.local)) {
        findings.push({
          line,
          name: entry.local,
          reason: `the file also declares "${entry.local}" itself, so a use of the import cannot be told apart without types`,
        });
      } else if (needsFile && taken) {
        findings.push({
          line,
          name: entry.local,
          reason: `"${KernelUtilitiesTransform.FILE_REPLACEMENT}" is already taken in this file; import BrowserFile under another name and use it in place of ${entry.local}`,
        });
      } else {
        byLocal.set(entry.local, entry);
      }
    }

    const total = new Map<string, number>();
    const uses: IUse[] = [];

    const visit = (node: TS.Node): void => {
      if (ts.isImportDeclaration(node)) {
        return;
      }

      const entry = ts.isIdentifier(node) ? byLocal.get(node.text) : undefined;

      if (entry && ts.isIdentifier(node) && !KernelUtilitiesTransform.isName({ ts, node })) {
        total.set(entry.local, (total.get(entry.local) ?? 0) + 1);

        const use = KernelUtilitiesTransform.classify({ ts, sourceFile, node, entry, findings });

        if (use) {
          uses.push(use);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    const accepted = KernelUtilitiesTransform.outermostLast({ uses });
    const edits = accepted.flatMap((use) => {
      return use.edit ? [use.edit] : [];
    });

    edits.push(
      ...KernelUtilitiesTransform.importEdits({ ts, sourceFile, accepted, total, bindings }),
    );

    return { edits, renamed: accepted.length, findings };
  }

  /** The uses whose text does not contain another use: those go first, and the rest in a later round. */
  private static outermostLast(opts: { uses: IUse[] }): IUse[] {
    const { uses } = opts;

    return uses.filter((use) => {
      return (
        !use.edit ||
        !uses.some((other) => {
          return (
            other !== use &&
            other.edit !== undefined &&
            use.edit !== undefined &&
            use.edit.start <= other.edit.start &&
            other.edit.end <= use.edit.end
          );
        })
      );
    });
  }

  private static collectEntries(opts: { ts: TTypeScript; sourceFile: TS.SourceFile }): IEntry[] {
    const entries: IEntry[] = [];

    const ardorImports = CodemodSource.ardorImports(opts);

    for (const entry of ardorImports) {
      if (entry.typeOnly) {
        continue;
      }

      const { declaration, specifier, local, imported } = entry;

      const bare = Object.hasOwn(KernelUtilitiesTransform.BARE, imported)
        ? KernelUtilitiesTransform.BARE[imported]
        : undefined;

      if (KernelUtilitiesTransform.OWNERS.has(imported)) {
        entries.push({ declaration, specifier, local, owner: imported });
      } else if (bare) {
        entries.push({ declaration, specifier, local, owner: bare.owner, member: bare.member });
      }
    }

    return entries;
  }

  private static isReplacementTaken(opts: {
    bindings: ReturnType<typeof NamespaceTransform.collectBindings>;
  }): boolean {
    const { bindings } = opts;
    const name = KernelUtilitiesTransform.FILE_REPLACEMENT;

    return bindings.declared.has(name) || bindings.imported.has(name);
  }

  /** A name, not a use: a property, a member, a key. */
  static isName(opts: { ts: TTypeScript; node: TS.Identifier }): boolean {
    const { ts, node } = opts;
    const { parent } = node;

    return (
      (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
      (ts.isQualifiedName(parent) && parent.right === node) ||
      (ts.isBindingElement(parent) && parent.propertyName === node) ||
      ((ts.isPropertyAssignment(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isMethodSignature(parent)) &&
        parent.name === node)
    );
  }

  private static classify(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.Identifier;
    entry: IEntry;
    findings: IFinding[];
  }): IUse | undefined {
    const { ts, sourceFile, node, entry, findings } = opts;
    const { parent } = node;
    const line = CodemodSource.lineOf({ sourceFile, node });

    if (ts.isExportSpecifier(parent) || ts.isShorthandPropertyAssignment(parent)) {
      findings.push({
        line,
        name: entry.local,
        reason: `${entry.owner} is removed and this use cannot be rewritten in place; replace it by hand (see the migration of the release)`,
      });

      return undefined;
    }

    if (entry.owner === KernelUtilitiesTransform.FILE_OWNER) {
      return KernelUtilitiesTransform.classifyFile({ ts, sourceFile, node, entry, findings });
    }

    const target =
      entry.member !== undefined
        ? node
        : ts.isPropertyAccessExpression(parent) && parent.expression === node
          ? parent
          : undefined;
    const member = entry.member ?? (ts.isPropertyAccessExpression(parent) ? parent.name.text : '');

    if (!target) {
      return undefined;
    }

    if (member === 'isNumber') {
      findings.push({
        line,
        name: `${entry.owner}.isNumber`,
        reason:
          "removed: it accepted a number or a string that reads as a finite number; write (typeof value === 'number' || typeof value === 'string') && !Number.isNaN(Number.parseFloat(String(value))) && Number.isFinite(Number(value))",
      });

      return undefined;
    }

    const call = target.parent;
    const isCalled = ts.isCallExpression(call) && call.expression === target;

    if (member !== 'isDefined' && member !== 'isString' && member !== 'isBrowser') {
      return undefined;
    }

    const args = ts.isCallExpression(call) ? call.arguments : [];
    const [argument] = args;
    const arity = member === 'isBrowser' ? 0 : 1;

    if (
      !isCalled ||
      !ts.isCallExpression(call) ||
      args.length !== arity ||
      (argument !== undefined && ts.isSpreadElement(argument))
    ) {
      findings.push({
        line,
        name: `${entry.owner}.${member}`,
        reason: `removed and not called with ${arity === 0 ? 'no argument' : 'one argument'} here; write the check by hand: ${KernelUtilitiesTransform.describe({ member })}`,
      });

      return undefined;
    }

    const body = KernelUtilitiesTransform.body({ ts, sourceFile, member, argument });
    const wrapped = KernelUtilitiesTransform.needsParentheses({ ts, node: call });

    return {
      entry,
      edit: {
        start: call.getStart(sourceFile),
        end: call.getEnd(),
        text: wrapped ? `(${body})` : body,
      },
    };
  }

  private static classifyFile(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.Identifier;
    entry: IEntry;
    findings: IFinding[];
  }): IUse | undefined {
    const { ts, sourceFile, node, entry, findings } = opts;
    const { parent } = node;
    const replacement = KernelUtilitiesTransform.FILE_REPLACEMENT;
    const line = CodemodSource.lineOf({ sourceFile, node });

    if (entry.member !== undefined) {
      // A bare `toDataUrl`: it becomes `BrowserFile.toDataURL`, and the import gains BrowserFile.
      return {
        entry,
        edit: {
          start: node.getStart(sourceFile),
          end: node.getEnd(),
          text: `${replacement}.${entry.member}`,
        },
      };
    }

    if (ts.isPropertyAccessExpression(parent) && parent.name.text === 'REVOKE_DELAY_MS') {
      findings.push({
        line,
        name: 'FileUtility.REVOKE_DELAY_MS',
        reason: 'removed: BrowserFile keeps the delay private; declare your own constant',
      });
    }

    const owner = entry.local === KernelUtilitiesTransform.FILE_OWNER ? replacement : entry.local;
    const member =
      ts.isPropertyAccessExpression(parent) && parent.expression === node
        ? MemberRenames.find({ owner: replacement, member: parent.name.text })
        : undefined;

    if (member && ts.isPropertyAccessExpression(parent)) {
      return {
        entry,
        edit: {
          start: node.getStart(sourceFile),
          end: parent.getEnd(),
          text: `${owner}.${member}`,
        },
      };
    }

    // An alias keeps its uses as they are: only the imported name changes.
    return entry.local === KernelUtilitiesTransform.FILE_OWNER
      ? {
          entry,
          edit: { start: node.getStart(sourceFile), end: node.getEnd(), text: replacement },
        }
      : { entry };
  }

  private static describe(opts: { member: string }): string {
    const { member } = opts;

    if (member === 'isDefined') {
      return 'value != null';
    }

    return member === 'isString' ? "typeof value === 'string'" : "typeof window !== 'undefined'";
  }

  private static body(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    member: string;
    argument: TS.Expression | undefined;
  }): string {
    const { ts, sourceFile, member, argument } = opts;

    if (!argument) {
      return "typeof window !== 'undefined'";
    }

    const text = argument.getText(sourceFile);
    const isSimple =
      ts.isIdentifier(argument) ||
      ts.isPropertyAccessExpression(argument) ||
      ts.isElementAccessExpression(argument) ||
      ts.isCallExpression(argument) ||
      ts.isParenthesizedExpression(argument) ||
      ts.isNonNullExpression(argument) ||
      ts.isStringLiteralLike(argument) ||
      ts.isNumericLiteral(argument) ||
      argument.kind === ts.SyntaxKind.ThisKeyword;
    const operand = isSimple ? text : `(${text})`;

    return member === 'isDefined' ? `${operand} != null` : `typeof ${operand} === 'string'`;
  }

  /** The comparison binds looser than a unary operator, a member access or a comparison around it. */
  private static needsParentheses(opts: { ts: TTypeScript; node: TS.Node }): boolean {
    const { ts, node } = opts;
    const { parent } = node;
    const { SyntaxKind } = ts;

    if (ts.isBinaryExpression(parent)) {
      return ![
        SyntaxKind.AmpersandAmpersandToken,
        SyntaxKind.BarBarToken,
        SyntaxKind.QuestionQuestionToken,
        SyntaxKind.EqualsToken,
        SyntaxKind.CommaToken,
      ].includes(parent.operatorToken.kind);
    }

    return (
      ts.isPrefixUnaryExpression(parent) ||
      ts.isPostfixUnaryExpression(parent) ||
      ts.isTypeOfExpression(parent) ||
      ts.isVoidExpression(parent) ||
      ts.isAwaitExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent) ||
      (ts.isCallExpression(parent) && parent.expression === node) ||
      ts.isTaggedTemplateExpression(parent)
    );
  }

  private static importEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    accepted: IUse[];
    total: Map<string, number>;
    bindings: ReturnType<typeof NamespaceTransform.collectBindings>;
  }): ISourceEdit[] {
    const { ts, sourceFile, accepted, total, bindings } = opts;
    const replacement = KernelUtilitiesTransform.FILE_REPLACEMENT;
    const consumed = new Map<string, number>();
    const edits: ISourceEdit[] = [];
    const added = new Set<string>();

    for (const { entry } of accepted) {
      consumed.set(entry.local, (consumed.get(entry.local) ?? 0) + 1);
    }

    const entries = [
      ...new Map(
        accepted.map((use) => {
          return [use.entry.specifier, use.entry];
        }),
      ).values(),
    ];
    const declarations = new Set(
      entries.map((entry) => {
        return entry.declaration;
      }),
    );

    for (const declaration of declarations) {
      const named = declaration.importClause?.namedBindings;

      if (!declaration.importClause || !named || !ts.isNamedImports(named)) {
        continue;
      }

      const mine = entries.filter((entry) => {
        return entry.declaration === declaration;
      });
      const names: string[] = [];

      for (const element of named.elements) {
        const entry = mine.find((candidate) => {
          return candidate.specifier === element;
        });

        if (!entry) {
          names.push(element.getText(sourceFile));
        } else if (
          entry.owner === KernelUtilitiesTransform.FILE_OWNER &&
          entry.member === undefined
        ) {
          names.push(element.propertyName ? `${replacement} as ${element.name.text}` : replacement);
          added.add(replacement);
        } else if (consumed.get(entry.local) !== total.get(entry.local)) {
          names.push(element.getText(sourceFile));
        }
      }

      const wantsFile = mine.some((entry) => {
        return entry.owner === KernelUtilitiesTransform.FILE_OWNER && entry.member !== undefined;
      });

      if (wantsFile && !added.has(replacement) && !bindings.imported.has(replacement)) {
        names.push(replacement);
        added.add(replacement);
      }

      edits.push(
        names.length === 0
          ? NamespaceTransform.removeImport({
              ts,
              sourceFile,
              declaration,
              clause: declaration.importClause,
              named,
            })
          : {
              start: named.getStart(sourceFile),
              end: named.getEnd(),
              text: NamespaceTransform.formatNames({ sourceFile, declaration, named, names }),
            },
      );
    }

    return edits;
  }
}
