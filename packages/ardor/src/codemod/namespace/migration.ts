import { ClassRenameTransform } from './class-rename.transform.ts';
import { DurationTransform } from './duration.transform.ts';
import { KernelUtilitiesTransform } from './kernel-utilities.transform.ts';
import { LoggerTransform } from './logger.transform.ts';
import { NamespaceTransform } from './transform.ts';
import type { ICodemodInput, ICodemodResult } from '../cli/command.ts';

/**
 * Every pass of `ardor codemod namespace` over one file: the renames to class members and plain
 * types, the renamed classes and members, the removed kernel utilities, then the move off the kernel
 * logger. A later pass reads the output of the one before, but a finding must point at the line of
 * the file as it is on disk, so the findings of the later passes come from the original text and
 * only the text comes from the chain.
 */
export class Migration {
  static run(opts: ICodemodInput): ICodemodResult {
    const { ts, fileName, text, hooks } = opts;
    const names = NamespaceTransform.run({ ts, fileName, text, hooks });
    const classesOnOriginal = ClassRenameTransform.run({ ts, fileName, text, hooks });
    const classes = ClassRenameTransform.run({ ts, fileName, text: names.text, hooks });
    const utilitiesOnOriginal = KernelUtilitiesTransform.run({ ts, fileName, text, hooks });
    const utilities = KernelUtilitiesTransform.run({ ts, fileName, text: classes.text, hooks });
    const loggerOnOriginal = LoggerTransform.run({ ts, fileName, text });
    const logger = LoggerTransform.run({ ts, fileName, text: utilities.text });
    const durationOnOriginal = DurationTransform.run({ ts, fileName, text, hooks });
    const duration = DurationTransform.run({ ts, fileName, text: logger.text, hooks });

    return {
      text: duration.text,
      renamed:
        names.renamed + classes.renamed + utilities.renamed + logger.renamed + duration.renamed,
      findings: [
        ...names.findings,
        ...classesOnOriginal.findings,
        ...utilitiesOnOriginal.findings,
        ...loggerOnOriginal.findings,
        ...durationOnOriginal.findings,
      ],
    };
  }
}
