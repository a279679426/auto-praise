import { Module } from '@nestjs/common';
import {
  NfcAdminController,
  NfcTerminalController,
} from './nfc.controllers.js';
import { NfcStore } from './nfc-store.js';
import { NfcIdentity } from './nfc-identity.js';
import { NfcExecution } from './nfc-execution.js';
import { NfcAdmin } from './nfc-admin.js';
import { NfcLimiter } from './nfc-limiter.js';
import { NfcNotices } from './nfc-notices.js';
import { NfcRecovery } from './nfc-recovery.js';
import { NfcCards } from './nfc-cards.js';
@Module({
  controllers: [NfcAdminController, NfcTerminalController],
  providers: [
    NfcStore,
    NfcIdentity,
    NfcExecution,
    NfcAdmin,
    NfcLimiter,
    NfcNotices,
    NfcRecovery,
    NfcCards,
  ],
})
export class NfcModule {}
