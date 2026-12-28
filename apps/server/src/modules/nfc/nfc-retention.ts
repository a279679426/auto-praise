import type { NfcTerminal } from '../../generated/prisma/client.js';
import type { Tx } from './nfc-common.js';

const retentionMs = 90 * 24 * 60 * 60 * 1000;
export const pairingLifetimeMs = 5 * 60 * 1000;
const batchSize = 100;

export function terminalRetentionExpired(
  terminal: Pick<NfcTerminal, 'lastHeartbeatAt' | 'createdAt'>,
  current = new Date(),
): boolean {
  return (terminal.lastHeartbeatAt ?? terminal.createdAt).getTime() <= current.getTime() - retentionMs;
}

export async function purgeNfcTerminalData(tx: Tx, current: Date): Promise<boolean> {
  const cutoff = new Date(current.getTime() - retentionMs);
  const terminals = await tx.nfcTerminal.findMany({
    where: {
      retentionPurged: false,
      OR: [{ lastHeartbeatAt: { lte: cutoff } }, { lastHeartbeatAt: null, createdAt: { lte: cutoff } }],
    },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: batchSize,
  });
  const terminalIds = terminals.map(({ id }) => id);
  const pairings = terminalIds.length ? await tx.nfcPairing.findMany({
    where: { terminalId: { in: terminalIds } },
    select: { id: true },
  }) : [];
  const incomplete = await tx.nfcPairing.findMany({
    where: { terminalId: null, expiresAt: { lte: new Date(cutoff.getTime() + pairingLifetimeMs) } },
    select: { id: true },
    orderBy: { expiresAt: 'asc' },
    take: batchSize,
  });
  const pairingIds = [...pairings, ...incomplete].map(({ id }) => id);
  if (pairingIds.length) {
    await tx.auditLog.updateMany({
      where: { action: 'nfc.pair.confirm', target: { in: pairingIds } },
      data: { after: {} },
    });
    await tx.nfcPairing.deleteMany({ where: { id: { in: pairingIds } } });
  }
  if (terminalIds.length) {
    await tx.auditLog.updateMany({
      where: { action: 'nfc.terminal.revoke', target: { in: terminalIds } },
      data: { after: {} },
    });
    await tx.nfcCredential.deleteMany({ where: { terminalId: { in: terminalIds } } });
    await tx.nfcRequest.deleteMany({
      where: { OR: terminalIds.flatMap((id) => [
        { key: { startsWith: id + ':heartbeat:' } },
        { key: { contains: ':revoke:' + id + ':' } },
      ]) },
    });
    // Keep the foreign-key row for cards and historical tasks.
    await tx.nfcTerminal.updateMany({
      where: { id: { in: terminalIds } },
      data: {
        retentionPurged: true, revoked: true, name: '已清理终端', deviceInfo: {}, storeIds: [],
        lastHeartbeatAt: null, phase: 'PAUSED', foreground: false, nfcEnabled: false,
        sessionEnabled: false, version: { increment: 1 },
      },
    });
  }
  return terminals.length === batchSize || incomplete.length === batchSize;
}
