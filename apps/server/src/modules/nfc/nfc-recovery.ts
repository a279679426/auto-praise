import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { NfcStore } from './nfc-store.js';
import { NfcExecution } from './nfc-execution.js';
import { now } from './nfc-common.js';
import { purgeNfcTerminalData } from './nfc-retention.js';

@Injectable()
export class NfcRecovery
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(NfcRecovery.name);
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<void> | null = null;
  private failed = false;
  private nextRetentionAt = 0;
  constructor(
    private readonly data: NfcStore,
    private readonly execution: NfcExecution,
  ) {}
  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.sweep().finally(() => {
          this.running = null;
        });
    }, 5000);
    this.timer.unref();
  }
  private async sweep() {
    try {
      await this.data.transaction(async (tx) => {
        const active = await tx.nfcAttempt.findMany({
          where: {
            slotHeld: true,
            task: {
              is: {
                status: {
                  notIn: [
                    'SUCCEEDED',
                    'FAILED',
                    'CANCELLED',
                    'EXPIRED',
                    'UNKNOWN_RESULT',
                  ],
                },
              },
            },
            OR: [
              { leaseExpiresAt: { lte: now() } },
              { task: { is: { expiresAt: { lte: now() } } } },
            ],
          },
          take: 100,
          orderBy: { leaseExpiresAt: 'asc' },
        });
        for (const attempt of active) {
          const terminal = await tx.nfcTerminal.findUniqueOrThrow({
            where: { id: attempt.terminalId },
          });
          await this.execution.refresh(tx, terminal);
        }
        const expired = await tx.nfcTask.findMany({
          where: { status: 'QUEUED', expiresAt: { lte: now() } },
          take: 100,
        });
        for (const task of expired) {
          await tx.nfcTask.update({
            where: { id: task.id },
            data: { status: 'EXPIRED', version: { increment: 1 } },
          });
          await this.execution.touchBatch(tx, task.batchId);
        }
        // Heartbeat retries have a one-day replay window; business idempotency records remain durable.
        await tx.nfcRequest.deleteMany({
          where: {
            key: { contains: ':heartbeat:' },
            createdAt: { lt: new Date(Date.now() - 86400000) },
          },
        });
      });
      const current = now();
      if (current.getTime() >= this.nextRetentionAt) {
        const hasMore = await this.data.transaction((tx) => purgeNfcTerminalData(tx, current));
        this.nextRetentionAt = current.getTime() + (hasMore ? 0 : 60 * 60 * 1000);
      }
      this.failed = false;
    } catch {
      if (!this.failed)
        this.logger.error({
          phase: 'nfc_recovery',
          code: 'RECOVERY_UNAVAILABLE',
          message: 'NFC 状态恢复暂不可用',
        });
      this.failed = true;
    }
  }
  async onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
