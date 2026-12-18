import type * as TS from 'typescript';

import type { ICodemodInput, ICodemodResult } from '../cli/command';
import { CodemodSource, type IArdorImport, type ISourceEdit } from '../engine/source';
import { KernelUtilitiesTransform } from './kernel-utilities.transform';
import { ClassRenames, MemberRenames, NamespaceModules, OptionRenames } from './renames';
import { type IFinding, NamespaceTransform, type TTypeScript } from './transform';

type TBindings = ReturnType<typeof NamespaceTransform.collectBindings>;

/** One import of a renamed class and the name it takes. */
interface IClassEntry {
  entry: IArdorImport;
  next: string;
}

/**
 * Renames the classes the ARDOR packages now export under another name (`Features` becomes
 * `Feature`) in the import and at each use, and the static members renamed in place
 * (`BrowserFile.toDataUrl` becomes `BrowserFile.toDataURL`), and the constructor options renamed in
 * place (`new DefaultNetworkRequestService({ baseUrl })`, with `super({ baseUrl })` and `this.baseUrl` in
 * a subclass the file declares). An aliased import keeps its alias and
 * a re-export by name keeps the exported name. It reads syntax only: a file that declares the old name
 * itself, or holds the new name from somewhere else, is listed in `findings` and left alone.
 */
export class ClassRenameTransform {
  static run(opts: ICodemodInput): ICodemodResult {
    const { ts, fileName, text } = opts;

    if (!text.includes('@venizia/ardor')) {
      return { text, renamed: 0, findings: [] };
    }

    const sourceFile = CodemodSource.parse({ ts, fileName, text });
    const findings: IFinding[] = [];
    const imports = CodemodSource.ardorImports({ ts, sourceFile });
    const bindings = NamespaceTransform.collectBindings({ ts, sourceFile });
    const classes = ClassRenameTransform.acceptClasses({ sourceFile, imports, bindings, findings });
    const owners = ClassRenameTransform.memberOwners({ imports, bindings });
    const optionOwners = ClassRenameTransform.optionOwners({ ts, sourceFile, imports, bindings });

    if (classes.length === 0 && owners.size === 0 && optionOwners.size === 0) {
      return { text, renamed: 0, findings };
    }

    // An aliased import changes only in the import: its uses read the alias.
    const byLocal = new Map(
      classes
        .filter((found) => {
          return !found.entry.specifier.propertyName;
        })
        .map((found) => {
          return [found.entry.local, found];
        }),
    );
    const edits: ISourceEdit[] = [];

    const visit = (node: TS.Node): void => {
      if (ts.isImportDeclaration(node)) {
        return;
      }

      const edit =
        ClassRenameTransform.memberEdit({ ts, sourceFile, node, owners }) ??
        ClassRenameTransform.classEdit({ ts, sourceFile, node, byLocal, findings });

      if (edit) {
        edits.push(edit);
      }

      edits.push(
        ...ClassRenameTransform.optionEdits({ ts, sourceFile, node, owners: optionOwners }),
      );
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    const renamed = edits.length;

    edits.push(...ClassRenameTransform.importEdits({ ts, sourceFile, classes, bindings }));

    return { text: CodemodSource.apply({ text, edits }), renamed, findings };
  }

  /** The imports of a renamed class that can be renamed: nothing in the file competes for either name. */
  private static acceptClasses(opts: {
    sourceFile: TS.SourceFile;
    imports: IArdorImport[];
    bindings: TBindings;
    findings: IFinding[];
  }): IClassEntry[] {
    const { sourceFile, imports, bindings, findings } = opts;
    const accepted: IClassEntry[] = [];

    for (const entry of imports) {
      const next = ClassRenames.find({ name: entry.imported });
      const reason = next ? ClassRenameTransform.conflict({ entry, next, bindings }) : undefined;

      if (next && reason) {
        findings.push({
          line: CodemodSource.lineOf({ sourceFile, node: entry.specifier }),
          name: entry.local,
          reason,
        });
      } else if (next) {
        accepted.push({ entry, next });
      }
    }

    return accepted;
  }

  private static conflict(opts: {
    entry: IArdorImport;
    next: string;
    bindings: TBindings;
  }): string | undefined {
    const { entry, next, bindings } = opts;

    if (bindings.declared.has(entry.local)) {
      return `the file also declares "${entry.local}" itself, so a use of the import cannot be told apart without types`;
    }

    const holder = bindings.imported.get(next);
    const isTaken =
      bindings.declared.has(next) ||
      (holder !== undefined && !NamespaceModules.isValid(holder.module));

    if (!entry.specifier.propertyName && isTaken) {
      return `"${next}" is already taken in this file; import ${next} under another name and use it in place of ${entry.local}`;
    }

    return undefined;
  }

  /** The local names of the imported classes that have a renamed member, to the class they name. */
  private static memberOwners(opts: {
    imports: IArdorImport[];
    bindings: TBindings;
  }): Map<string, string> {
    const { imports, bindings } = opts;
    const owners = new Map<string, string>();

    for (const { imported, local, typeOnly } of imports) {
      if (!typeOnly && MemberRenames.isOwner({ name: imported }) && !bindings.declared.has(local)) {
        owners.set(local, imported);
      }
    }

    return owners;
  }

  /** The imported classes with a renamed option, and the classes of the file that extend one, to the class they extend. */
  private static optionOwners(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    imports: IArdorImport[];
    bindings: TBindings;
  }): Map<string, string> {
    const { ts, sourceFile, imports, bindings } = opts;
    const owners = new Map<string, string>();

    for (const { imported, local, typeOnly } of imports) {
      if (!typeOnly && OptionRenames.isOwner({ name: imported }) && !bindings.declared.has(local)) {
        owners.set(local, imported);
      }
    }

    const declarations = sourceFile.statements.filter(ts.isClassDeclaration);

    for (const declaration of declarations) {
      const base = ClassRenameTransform.baseName({ ts, declaration });
      const owner = base === undefined ? undefined : owners.get(base);

      if (owner && declaration.name) {
        owners.set(declaration.name.text, owner);
      }
    }

    return owners;
  }

  /** The name a class extends, when it is a plain identifier. */
  private static baseName(opts: {
    ts: TTypeScript;
    declaration: TS.ClassLikeDeclaration;
  }): string | undefined {
    const { ts, declaration } = opts;
    const clause = declaration.heritageClauses?.find((candidate) => {
      return candidate.token === ts.SyntaxKind.ExtendsKeyword;
    });
    const base = clause?.types[0]?.expression;

    return base && ts.isIdentifier(base) ? base.text : undefined;
  }

  /** `new Owner({ key })`, and `super({ key })` and `this.key` in a class that extends an owner. */
  private static optionEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.Node;
    owners: Map<string, string>;
  }): ISourceEdit[] {
    const { ts, sourceFile, node, owners } = opts;

    if (owners.size === 0) {
      return [];
    }

    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      const owner = owners.get(node.expression.text);

      return owner
        ? ClassRenameTransform.literalEdits({
            ts,
            sourceFile,
            owner,
            argument: node.arguments?.[0],
          })
        : [];
    }

    const isSuperCall =
      ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword;
    const isThisRead =
      ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword;
    const owner =
      isSuperCall || isThisRead
        ? ClassRenameTransform.enclosingOwner({ ts, node, owners })
        : undefined;

    if (owner && ts.isCallExpression(node)) {
      return ClassRenameTransform.literalEdits({
        ts,
        sourceFile,
        owner,
        argument: node.arguments[0],
      });
    }

    const next =
      owner && ts.isPropertyAccessExpression(node)
        ? OptionRenames.find({ owner, option: node.name.text })
        : undefined;

    return next && ts.isPropertyAccessExpression(node)
      ? [{ start: node.name.getStart(sourceFile), end: node.name.getEnd(), text: next }]
      : [];
  }

  /** The owner the nearest class around `node` extends, directly or through a class of the file. */
  private static enclosingOwner(opts: {
    ts: TTypeScript;
    node: TS.Node;
    owners: Map<string, string>;
  }): string | undefined {
    const { ts, owners } = opts;
    let current: TS.Node | undefined = opts.node.parent;

    while (current && !ts.isClassLike(current)) {
      current = current.parent;
    }

    const base = current ? ClassRenameTransform.baseName({ ts, declaration: current }) : undefined;

    return base === undefined ? undefined : owners.get(base);
  }

  /** The renamed keys of the options object literal; a shorthand keeps its value. */
  private static literalEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    owner: string;
    argument: TS.Expression | undefined;
  }): ISourceEdit[] {
    const { ts, sourceFile, owner, argument } = opts;

    if (!argument || !ts.isObjectLiteralExpression(argument)) {
      return [];
    }

    return argument.properties.flatMap((property) => {
      const isKey = ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property);
      const name = isKey && ts.isIdentifier(property.name) ? property.name : undefined;
      const next = name ? OptionRenames.find({ owner, option: name.text }) : undefined;

      if (!name || !next) {
        return [];
      }

      return [
        {
          start: name.getStart(sourceFile),
          end: name.getEnd(),
          text: ts.isShorthandPropertyAssignment(property) ? `${next}: ${name.text}` : next,
        },
      ];
    });
  }

  /** `Owner.oldMember` on an imported class: the member name is replaced. */
  private static memberEdit(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.Node;
    owners: Map<string, string>;
  }): ISourceEdit | undefined {
    const { ts, sourceFile, node, owners } = opts;

    if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) {
      return undefined;
    }

    const owner = owners.get(node.expression.text);
    const next = owner ? MemberRenames.find({ owner, member: node.name.text }) : undefined;

    return next
      ? { start: node.name.getStart(sourceFile), end: node.name.getEnd(), text: next }
      : undefined;
  }

  /** One use of an imported renamed class. */
  private static classEdit(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.Node;
    byLocal: Map<string, IClassEntry>;
    findings: IFinding[];
  }): ISourceEdit | undefined {
    const { ts, sourceFile, node, byLocal, findings } = opts;
    const found = ts.isIdentifier(node) ? byLocal.get(node.text) : undefined;

    if (!found || !ts.isIdentifier(node) || KernelUtilitiesTransform.isName({ ts, node })) {
      return undefined;
    }

    const { parent } = node;
    const start = node.getStart(sourceFile);
    const end = node.getEnd();

    if (ts.isExportSpecifier(parent)) {
      return ClassRenameTransform.exportEdit({ sourceFile, node, parent, found, findings });
    }

    if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) {
      return { start, end, text: `${node.text}: ${found.next}` };
    }

    return { start, end, text: found.next };
  }

  /** `export { Features }` keeps the exported name: it becomes `export { Feature as Features }`. */
  private static exportEdit(opts: {
    sourceFile: TS.SourceFile;
    node: TS.Identifier;
    parent: TS.ExportSpecifier;
    found: IClassEntry;
    findings: IFinding[];
  }): ISourceEdit | undefined {
    const { sourceFile, node, parent, found, findings } = opts;
    const start = node.getStart(sourceFile);
    const end = node.getEnd();

    // `export { x as Features }` names an export of the file's own.
    if (parent.propertyName && parent.name === node) {
      return undefined;
    }

    if (parent.propertyName === node) {
      return { start, end, text: found.next };
    }

    findings.push({
      line: CodemodSource.lineOf({ sourceFile, node }),
      name: node.text,
      reason: `re-exported under its old name, as ${found.next} as ${node.text}; export ${found.next} by name to pass the new one on`,
      level: 'note',
    });

    return { start, end, text: `${found.next} as ${node.text}` };
  }

  /** The import lines, each renamed class under its new name (dropped when that name is already imported). */
  private static importEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    classes: IClassEntry[];
    bindings: TBindings;
  }): ISourceEdit[] {
    const { ts, sourceFile, classes, bindings } = opts;
    const edits: ISourceEdit[] = [];
    const declarations = new Set(
      classes.map((found) => {
        return found.entry.declaration;
      }),
    );

    for (const declaration of declarations) {
      const clause = declaration.importClause;
      const named = clause?.namedBindings;

      if (!clause || !named || !ts.isNamedImports(named)) {
        continue;
      }

      const names = named.elements.flatMap((element) => {
        return ClassRenameTransform.specifierText({ sourceFile, element, classes, bindings });
      });

      edits.push(
        names.length === 0
          ? NamespaceTransform.removeImport({ ts, sourceFile, declaration, clause, named })
          : {
              start: named.getStart(sourceFile),
              end: named.getEnd(),
              text: NamespaceTransform.formatNames({ sourceFile, declaration, named, names }),
            },
      );
    }

    return edits;
  }

  private static specifierText(opts: {
    sourceFile: TS.SourceFile;
    element: TS.ImportSpecifier;
    classes: IClassEntry[];
    bindings: TBindings;
  }): string[] {
    const { sourceFile, element, classes, bindings } = opts;
    const found = classes.find((candidate) => {
      return candidate.entry.specifier === element;
    });

    if (!found) {
      return [element.getText(sourceFile)];
    }

    const prefix = element.isTypeOnly ? 'type ' : '';

    if (element.propertyName) {
      return [`${prefix}${found.next} as ${element.name.text}`];
    }

    return bindings.imported.has(found.next) ? [] : [`${prefix}${found.next}`];
  }
}
