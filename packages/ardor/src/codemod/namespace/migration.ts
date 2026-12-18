import { KernelUtilitiesTransform } from './kernel-utilities.transform';
import { LoggerTransform } from './logger.transform';
import { NamespaceTransform } from './transform';
import type { ICodemodInput, ICodemodResult } from '../cli/command';

/**
 * Every pass of `ardor codemod namespace` over one file: the renames to class members and plain
 * types, the removed kernel utilities, then the move off the kernel logger. A later pass reads the
 * output of the one before, but a finding must point at the line of the file as it is on disk, so
 * the findings of the utilities and logger passes come from the original text and only the text
 * comes from the chain.
 */
export class Migration {
  static run(opts: ICodemodInput): ICodemodResult {
    const { ts, fileName, text, hooks } = opts;
    const names = NamespaceTransform.run({ ts, fileName, text, hooks });
    const utilitiesOnOriginal = KernelUtilitiesTransform.run({ ts, fileName, text, hooks });
    const utilities = KernelUtilitiesTransform.run({ ts, fileName, text: names.text, hooks });
    const loggerOnOriginal = LoggerTransform.run({ ts, fileName, text });
    const logger = LoggerTransform.run({ ts, fileName, text: utilities.text });

    return {
      text: logger.text,
      renamed: names.renamed + utilities.renamed + logger.renamed,
      findings: [...names.findings, ...utilitiesOnOriginal.findings, ...loggerOnOriginal.findings],
    };
  }
}
