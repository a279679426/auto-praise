import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../../common/prisma.service.js';
import type { Tx } from './nfc-common.js';
import { NfcStore } from './nfc-store.js';

function fixture() {
  return new NfcStore({
    $transaction: async (run: (tx: Tx) => Promise<unknown>) =>
      run({ $executeRaw: async () => 0 } as unknown as Tx),
  } as unknown as PrismaService);
}
describe('NFC storage error boundary', () => {
  it('does not forward driver arguments to the shared exception logger', async () => {
    const secret = 'private.example/token-and-tag-data';
    const error = await fixture()
      .transaction(async () => {
        throw Object.assign(new Error(secret), { code: 'P2002' });
      })
      .catch((e) => e as HttpException);
    expect(error.getStatus()).toBe(503);
    expect(error.message).toContain('P2002');
    expect(error.message).not.toContain(secret);
    expect(error.stack).not.toContain(secret);
    expect(error.cause).toBeUndefined();
  });
  it('preserves domain conflicts and their status', async () => {
    const conflict = new HttpException(
      { code: 'STATE_CONFLICT', message: '状态冲突' },
      409,
    );
    await expect(
      fixture().transaction(async () => {
        throw conflict;
      }),
    ).rejects.toBe(conflict);
  });
});
