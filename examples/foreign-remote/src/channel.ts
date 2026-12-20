import { IPCChannelHook } from '@venizia/ardor/remote/react';
import type { InventoryContract, ShellContract } from 'foreign-host/contract';

export const useInventoryToShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();
