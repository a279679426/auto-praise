import {
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service.js';
import type { Tx } from './nfc-common.js';
import { digest, fail, json } from './nfc-common.js';

@Injectable()
export class NfcStore {
  constructor(readonly db: PrismaService) {}
  read<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.$transaction(run, { isolationLevel: 'RepeatableRead' });
  }
  async transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    // Pilot deployment: serialize NFC mutations in PostgreSQL, including across processes.
    // Existing merchant/AI queries do not acquire this lock.
    try {
      return await this.db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(189731, 1)`;
          return run(tx);
        },
        { maxWait: 10000, timeout: 20000 },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof error.code === 'string' &&
        /^P\d{4}$/.test(error.code)
          ? error.code
          : 'UNKNOWN';
      // Driver exceptions can embed mutation arguments. Do not propagate URLs, observations or credentials to the shared logger.
      throw new ServiceUnavailableException('NFC_STORAGE_UNAVAILABLE:' + code);
    }
  }
  async once<T>(
    tx: Tx,
    owner: string,
    operation: string,
    requestId: string,
    input: unknown,
    run: () => Promise<T>,
  ): Promise<T> {
    const key = `${owner}:${operation}:${requestId}`;
    const fingerprint = digest(input);
    const existing = await tx.nfcRequest.findUnique({ where: { key } });
    if (existing) {
      if (existing.digest !== fingerprint)
        fail('IDEMPOTENCY_CONFLICT', '同一请求编号的内容发生变化');
      return existing.response as T;
    }
    const result = await run();
    await tx.nfcRequest.create({
      data: { key, digest: fingerprint, response: json(result) },
    });
    return result;
  }
}
