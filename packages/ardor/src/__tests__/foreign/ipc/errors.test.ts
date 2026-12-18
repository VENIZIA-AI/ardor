import { describe, expect, test } from 'bun:test';

import { HTTP } from '@venizia/ignis-helpers/common';

import { IPCErrorCodes, IPCErrorFactory, IPCSchema } from '../../../foreign/ipc/index.ts';
import { rejectionOf, schemaOf } from './ipc.helper.ts';

const isText = (value: unknown): value is string => {
  return typeof value === 'string';
};

describe('IPCErrorFactory', () => {
  test('create sets the status and the code', () => {
    const error = IPCErrorFactory.create({ code: IPCErrorCodes.TIMEOUT });

    expect(error).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
      normalized: { code: IPCErrorCodes.TIMEOUT },
    });
  });

  test('toWire keeps an IPC error and hides any other', () => {
    const kept = IPCErrorFactory.toWire({
      error: IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN, message: 'no' }),
    });
    const hidden = IPCErrorFactory.toWire({ error: new Error('secret') });

    expect(kept).toEqual({
      statusCode: HTTP.ResultCodes.RS_4.Forbidden,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
      message: 'no',
    });
    expect(hidden.code).toBe(IPCErrorCodes.HANDLER_FAILED);
    expect(hidden.message).not.toContain('secret');
  });

  test('fromWire rebuilds a known code and reads anything else as handler_failed', () => {
    const known = IPCErrorFactory.fromWire({
      error: { statusCode: 200, code: IPCErrorCodes.INVALID, message: 'bad' },
    });
    const unknown = IPCErrorFactory.fromWire({
      error: { statusCode: 418, code: 'teapot', message: 'leak' },
    });

    expect(known).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
      message: 'bad',
    });
    expect(unknown).toMatchObject({ statusCode: HTTP.ResultCodes.RS_5.InternalServerError });
    expect(unknown.message).not.toContain('leak');
  });
});

describe('IPCSchema.validate', () => {
  test('answers the value, or 422 naming the path and not the data', async () => {
    const schema = schemaOf({ check: isText, path: ['user', 'name'] });
    const value = await IPCSchema.validate({ schema, value: 'ok' });
    const error = await rejectionOf({
      task: IPCSchema.validate({ schema, value: 'top-secret-1'.length }),
    });

    expect(value).toBe('ok');
    expect(error).toMatchObject({ statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity });
    expect(error instanceof Error ? error.message : '').toContain('user.name');
    expect(error instanceof Error ? error.message : '').not.toContain('12');
  });
});
