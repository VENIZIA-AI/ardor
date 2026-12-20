import { ForeignFrame } from '@venizia/ardor/remote';
import { InventoryContract } from 'foreign-host/contract';

// The host lists this page with a heartbeat. The link on the page goes to a page that never connects.
await ForeignFrame.connect({ contractVersion: InventoryContract.version });
