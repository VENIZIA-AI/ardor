import { describe, expect, test } from 'bun:test';

import * as remote from '../../../foreign/remote/index.ts';

describe('the remote entry', () => {
  test('offers what a remote without React needs from the same entry', () => {
    expect(remote.ForeignContract).toBeDefined();
    expect(remote.ForeignCommands.CHECK_LEAVE).toBe('foreign.check_leave');
    expect(remote.IPCContract).toBeDefined();
    expect(remote.IPCChannelHandle).toBeDefined();
  });
});
