import { type ISize, SizeMultipliers, SizeUnits } from '@venizia/ignis-helpers/common';
import { IPCErrorCodes } from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';
import type {
  IIPCCommandDescription,
  IIPCContractDescription,
  IIPCEventDescription,
  TIPCJSONSchema,
} from './contract.ts';

const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const toText = (value: unknown): string | undefined => {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
};

/** A JSON Schema is a plain object or `true`; an absent one means any value. */
const toSchema = (value: unknown): TIPCJSONSchema | undefined => {
  return value === undefined || value === true ? true : isObject(value) ? value : undefined;
};

const toCommand = (value: unknown): IIPCCommandDescription | undefined => {
  if (!isObject(value)) {
    return undefined;
  }

  const name = toText(value.name);
  const description = toText(value.description);
  const output = toSchema(value.output);
  const input = value.input === undefined ? undefined : toSchema(value.input);
  const { callers } = value;
  const isCallersValid =
    callers === undefined ||
    (Array.isArray(callers) &&
      callers.every((caller) => {
        return typeof caller === 'string';
      }));

  if (
    name === undefined ||
    description === undefined ||
    output === undefined ||
    (input === undefined && value.input !== undefined) ||
    !isCallersValid
  ) {
    return undefined;
  }

  return {
    name,
    description,
    ...(input !== undefined && { input }),
    output,
    ...(Array.isArray(callers) && { callers: callers.map(String) }),
  };
};

const toEvent = (value: unknown): IIPCEventDescription | undefined => {
  if (!isObject(value)) {
    return undefined;
  }

  const name = toText(value.name);
  const description = toText(value.description);
  const data = toSchema(value.data);

  return name === undefined || description === undefined || data === undefined
    ? undefined
    : { name, description, data };
};

const toList = <T>(opts: {
  value: unknown;
  convert: (value: unknown) => T | undefined;
}): T[] | undefined => {
  const { value, convert } = opts;

  if (!Array.isArray(value)) {
    return undefined;
  }

  const items = value.map(convert);

  return items.every((item) => {
    return item !== undefined;
  })
    ? items
    : undefined;
};

/** The longest description of a contract `IPCDescription.parse` reads unless its caller sets another: 1 MiB of JSON text. */
const DEFAULT_MAX_SIZE: ISize = { value: 1, unit: SizeUnits.MEGABYTE };

/** Reads the contract a remote states, which the host cannot trust; the writing side is `IPCContract.describe`. */
export class IPCDescription {
  /**
   * Reads what a remote stated as its contract, which the host cannot trust: a JSON round trip (a cycle or a `BigInt`
   * makes `JSON.stringify` throw), at most `maxSize` of JSON text, then a new object of the known fields only.
   * Throws `422 ipc.invalid` when the value has the wrong shape, is too large, or cannot be written as JSON.
   * @default maxSize 1 MiB
   */
  static parse(opts: { value: unknown; maxSize?: ISize }): IIPCContractDescription {
    const maxBytes = SizeMultipliers.requireBytes({
      size: opts.maxSize ?? DEFAULT_MAX_SIZE,
      name: 'IPCDescription.parse maxSize',
    });
    const description = IPCDescription.read({ value: opts.value, maxBytes });

    if (!description) {
      throw IPCErrorFactory.create({
        code: IPCErrorCodes.INVALID,
        message:
          '[IPC] the contract has the wrong shape or is too large | give what IPCContract.describe answers',
      });
    }

    return description;
  }

  private static read(opts: {
    value: unknown;
    maxBytes: number;
  }): IIPCContractDescription | undefined {
    let text: string | undefined;

    try {
      text = JSON.stringify(opts.value);
      // oxlint-disable-next-line @venizia/no-silent-catch -- a value that cannot be written as JSON is refused as a wrong shape
    } catch {
      return undefined;
    }

    if (
      text === undefined ||
      text.length > opts.maxBytes ||
      new TextEncoder().encode(text).byteLength > opts.maxBytes
    ) {
      return undefined;
    }

    const copy: unknown = JSON.parse(text);

    if (!isObject(copy)) {
      return undefined;
    }

    const version = toText(copy.version);
    const description = toText(copy.description);
    const commands = toList({ value: copy.commands, convert: toCommand });
    const events = toList({ value: copy.events, convert: toEvent });

    return version === undefined ||
      description === undefined ||
      commands === undefined ||
      events === undefined
      ? undefined
      : { version, description, commands, events };
  }
}
