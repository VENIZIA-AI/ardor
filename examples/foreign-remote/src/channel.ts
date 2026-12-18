import { IPCChannelHook } from '@venizia/ardor/remote';
import type { ShellContract } from 'foreign-host/contract';

import type { InventoryContract } from '#src/contract';

export const useShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();
