import type * as TS from 'typescript';

import type { ICodemodInput, ICodemodResult } from '../cli/command.ts';
import { CodemodSource, type IArdorImport, type ISourceEdit } from '../engine/source.ts';
import { ClassRenames, MemberRenames, NamespaceModules, OptionRenames } from './renames.ts';
import {
  type IBindings,
  type IFinding,
  NamespaceTransform,
  type TTypeScript,
} from './transform.ts';

/** One import of a renamed class and the name it takes. */
interface IClassEntry {
  entry: IArdorImport;
  next: string;
}

/** A class whose constructor takes renamed options: an imported one, or a class of the file that extends it. */
interface IOptionOwner {
  owner: string;
  /** `new` on it hands its options to the owner: neither it nor a class of the file between declares a constructor. */
  passesOptions: boolean;
}

/** The imported classes with a renamed static member, and the classes with renamed options, by local name. */
interface IOwners {
  members: Map<string, string>;
  options: Map<string, IOptionOwner>;
}

/**
 * Renames the classes the ARDOR packages now export under another name (`Features` becomes
 * `Feature`) in the import and at each use, and the static members renamed in place
 * (`BrowserFile.toDataUrl` becomes `BrowserFile.toDataURL`), and the constructor options renamed in
 * place (`new DefaultNetworkRequestService({ baseUrl })`, with `super({ baseUrl })` and `this.baseUrl` in
 * a subclass the file declares; `new` on that subclass only when no constructor stands between). An
 * aliased import keeps its alias (an alias equal to the new name is dropped) and a re-export by name keeps the exported name. It reads syntax only:
 * a file that declares the old name itself, or holds the new name from somewhere else, a subclass that
 * declares a field with an old option name, and every key or property with an old option name it did
 * not rename, in a file that imports the class, are listed in `findings` and left alone.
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
    const handled = new Set<number>();
    const owners = ClassRenameTransform.owners({
      ts,
      sourceFile,
      imports,
      bindings,
      findings,
      handled,
    });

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
        ClassRenameTransform.memberEdit({ ts, sourceFile, node, owners: owners.members }) ??
        ClassRenameTransform.classEdit({ ts, sourceFile, node, byLocal, findings });

      if (edit) {
        edits.push(edit);
      }

      edits.push(
        ...ClassRenameTransform.optionEdits({
          ts,
          sourceFile,
          node,
          owners: owners.options,
          findings,
          handled,
        }),
      );
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    const renamed = edits.length;

    for (const done of edits) {
      handled.add(done.start);
    }

    findings.push(...ClassRenameTransform.leftOptions({ ts, sourceFile, imports, handled }));

    edits.push(...ClassRenameTransform.importEdits({ ts, sourceFile, classes, bindings }));

    return { text: CodemodSource.apply({ text, edits }), renamed, findings };
  }

  /** The imports of a renamed class that can be renamed: nothing in the file competes for either name. */
  private static acceptClasses(opts: {
    sourceFile: TS.SourceFile;
    imports: IArdorImport[];
    bindings: IBindings;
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
    bindings: IBindings;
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

  /**
   * The local names of the imported classes with a renamed member or renamed options, and the
   * classes of the file that extend an options owner. A class that declares a field with an old
   * option name is listed and left out, with the classes that extend it.
   */
  private static owners(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    imports: IArdorImport[];
    bindings: IBindings;
    findings: IFinding[];
    handled: Set<number>;
  }): IOwners {
    const { ts, sourceFile, imports, bindings, findings, handled } = opts;
    const members = new Map<string, string>();
    const options = new Map<string, IOptionOwner>();

    for (const { imported, local, typeOnly } of imports) {
      if (typeOnly || bindings.declared.has(local)) {
        continue;
      }

      if (MemberRenames.isOwner({ name: imported })) {
        members.set(local, imported);
      }

      if (OptionRenames.isOwner({ name: imported })) {
        options.set(local, { owner: imported, passesOptions: true });
      }
    }

    const declarations = sourceFile.statements.filter(ts.isClassDeclaration);

    for (const declaration of declarations) {
      const base = ClassRenameTransform.baseName({ ts, declaration });
      const found = base === undefined ? undefined : options.get(base);

      if (!found || !declaration.name) {
        continue;
      }

      const field = ClassRenameTransform.ownField({ ts, declaration, owner: found.owner });

      if (field) {
        handled.add(field.getStart(sourceFile));
        findings.push({
          line: CodemodSource.lineOf({ sourceFile, node: declaration.name }),
          name: declaration.name.text,
          reason: `declares its own "${field.text}", so its uses cannot be told apart from the option of ${found.owner} without types; rename what belongs to ${found.owner} by hand`,
        });
        continue;
      }

      options.set(declaration.name.text, {
        owner: found.owner,
        passesOptions:
          found.passesOptions && !declaration.members.some(ts.isConstructorDeclaration),
      });
    }

    return { members, options };
  }

  /** The field, accessor or parameter property of a class named after an option of `owner`. */
  private static ownField(opts: {
    ts: TTypeScript;
    declaration: TS.ClassLikeDeclaration;
    owner: string;
  }): TS.Identifier | undefined {
    const { ts, declaration, owner } = opts;
    const names = declaration.members.flatMap((member): TS.Node[] => {
      if (ts.isConstructorDeclaration(member)) {
        return member.parameters
          .filter((parameter) => {
            return ts.isParameterPropertyDeclaration(parameter, member);
          })
          .map((parameter) => {
            return parameter.name;
          });
      }

      const isField =
        ts.isPropertyDeclaration(member) ||
        ts.isGetAccessorDeclaration(member) ||
        ts.isSetAccessorDeclaration(member);

      return isField ? [member.name] : [];
    });

    return names.find((name): name is TS.Identifier => {
      return (
        ts.isIdentifier(name) && OptionRenames.find({ owner, option: name.text }) !== undefined
      );
    });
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

  /**
   * `new Owner({ key })`, and `super({ key })` and `this.key` in a class that extends an owner. A
   * `new` on a class whose options may not reach the owner is listed, not renamed.
   */
  private static optionEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.Node;
    owners: Map<string, IOptionOwner>;
    findings: IFinding[];
    handled: Set<number>;
  }): ISourceEdit[] {
    const { ts, sourceFile, node, owners, findings, handled } = opts;

    if (owners.size === 0) {
      return [];
    }

    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      return ClassRenameTransform.newEdits({
        ts,
        sourceFile,
        node,
        name: node.expression,
        owners,
        findings,
        handled,
      });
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

    if (!owner || !ts.isPropertyAccessExpression(node)) {
      return [];
    }

    const next = OptionRenames.find({ owner, option: node.name.text });

    return next
      ? [{ start: node.name.getStart(sourceFile), end: node.name.getEnd(), text: next }]
      : [];
  }

  /** The options of `new Owner({ key })`, or a finding when they may not reach the owner. */
  private static newEdits(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    node: TS.NewExpression;
    name: TS.Identifier;
    owners: Map<string, IOptionOwner>;
    findings: IFinding[];
    handled: Set<number>;
  }): ISourceEdit[] {
    const { ts, sourceFile, node, name, owners, findings, handled } = opts;
    const found = owners.get(name.text);
    const edits = found
      ? ClassRenameTransform.literalEdits({
          ts,
          sourceFile,
          owner: found.owner,
          argument: node.arguments?.[0],
        })
      : [];

    if (!found || found.passesOptions || edits.length === 0) {
      return edits;
    }

    for (const skipped of edits) {
      handled.add(skipped.start);
    }

    findings.push({
      line: CodemodSource.lineOf({ sourceFile, node }),
      name: `new ${name.text}`,
      reason: `${name.text} or a class of the file it extends declares its own constructor, so these options may not reach ${found.owner}; rename them by hand where they do`,
    });

    return [];
  }

  /** Each key or property named after a renamed option, in a file that imports its class, that no edit renamed. */
  private static leftOptions(opts: {
    ts: TTypeScript;
    sourceFile: TS.SourceFile;
    imports: IArdorImport[];
    handled: Set<number>;
  }): IFinding[] {
    const { ts, sourceFile, imports, handled } = opts;
    const renamed = new Map<string, { owner: string; next: string }>();

    for (const { imported } of imports) {
      const optionEntries = Object.entries(OptionRenames.optionsOf({ owner: imported }));

      for (const [option, next] of optionEntries) {
        renamed.set(option, { owner: imported, next });
      }
    }

    const findings: IFinding[] = [];

    if (renamed.size === 0) {
      return findings;
    }

    const visit = (node: TS.Node): void => {
      const key = ClassRenameTransform.optionKey({ ts, node });
      const found = key ? renamed.get(key.text) : undefined;
      const start = key?.getStart(sourceFile);

      if (key && found && start !== undefined && !handled.has(start)) {
        handled.add(start);
        findings.push({
          line: CodemodSource.lineOf({ sourceFile, node: key }),
          name: `.${key.text}`,
          reason: `${found.owner} now takes "${found.next}": rename this one if it is that option or field (the options of doRequest, an options object built apart, a subclass in another file); a ${key.text} of another class, such as an IGNIS HttpDataSource, stays`,
        });
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    return findings;
  }

  /** A key or property name, or the name of a declared field or property signature. */
  private static optionKey(opts: {
    ts: TTypeScript;
    node: TS.Node;
  }): TS.Identifier | TS.StringLiteral | undefined {
    const { ts, node } = opts;
    const isDeclared = ts.isPropertyDeclaration(node) || ts.isPropertySignature(node);

    if (isDeclared && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
      return node.name;
    }

    return CodemodSource.propertyKey({ ts, node });
  }

  /** The owner the nearest class around `node` extends, directly or through a class of the file, unless that class declares an option name as a field. */
  private static enclosingOwner(opts: {
    ts: TTypeScript;
    node: TS.Node;
    owners: Map<string, IOptionOwner>;
  }): string | undefined {
    const { ts, owners } = opts;
    let current: TS.Node | undefined = opts.node.parent;

    while (current && !ts.isClassLike(current)) {
      current = current.parent;
    }

    const base = current ? ClassRenameTransform.baseName({ ts, declaration: current }) : undefined;
    const owner = base === undefined ? undefined : owners.get(base)?.owner;

    return current && owner && !ClassRenameTransform.ownField({ ts, declaration: current, owner })
      ? owner
      : undefined;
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

    if (!found || !ts.isIdentifier(node) || CodemodSource.isName({ ts, node })) {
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
    bindings: IBindings;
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
    bindings: IBindings;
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
      const alias = element.name.text === found.next ? '' : ` as ${element.name.text}`;

      return [`${prefix}${found.next}${alias}`];
    }

    return bindings.imported.has(found.next) ? [] : [`${prefix}${found.next}`];
  }
}
