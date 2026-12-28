import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma.service.js';
import type { GenerationTask } from '../../generated/prisma/client.js';
import { buildPlatformButtons } from '../workspace/review-url.js';
import { AgnesProvider } from './agnes.provider.js';
import { GenerationRunner } from './generation-runner.service.js';

const messages: Record<string, string> = {
  AI_NOT_CONFIGURED: '门店暂未开通文案服务，请联系工作人员',
  AI_AUTH_FAILED: '文案服务暂不可用，请联系门店工作人员',
  AI_RATE_LIMITED: '文案服务繁忙，请稍后重新生成',
  AI_PROVIDER_ERROR: '生成失败，请稍后重试',
  AI_NETWORK_ERROR: '文案服务连接失败，请稍后重试',
  AI_INVALID_RESPONSE: '生成内容不符合要求，请重试或联系工作人员',
  AI_TIMEOUT: '生成超时，请稍后重新生成',
  WAIT_TIMEOUT: '等待超时，请稍后重新生成',
  ENTRY_UNAVAILABLE: '入口已停用或配置已变更，请联系工作人员',
  SERVICE_RESTARTED: '服务已重启，本次生成已中断，请重新生成',
  GENERATION_FAILED: '生成失败，请稍后重试',
};

@Injectable()
export class GenerationService {
  constructor(
    private readonly db: PrismaService,
    private readonly provider: AgnesProvider,
    private readonly runner: GenerationRunner,
    private readonly config: ConfigService,
  ) {}
  private hash(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new NotFoundException('生成记录不存在或无权访问');
    return createHash('sha256').update(token).digest('hex');
  }
  private async entry(entryCode: string) {
    const entry = await this.db.device.findUnique({
      where: { entryCode },
      include: { store: true, merchant: true },
    });
    if (
      !entry ||
      entry.type !== 'qr' ||
      entry.status !== 'active' ||
      entry.store.status !== 'active' ||
      entry.merchant.status !== 'active' ||
      entry.merchantId !== entry.store.merchantId
    )
      throw new NotFoundException('入口不存在或已停用');
    return entry;
  }
  view(task: GenerationTask) {
    return {
      id: task.id,
      status: task.status,
      result: task.status === 'succeeded' ? task.result : null,
      message: task.errorCode
        ? (messages[task.errorCode] ?? '生成未完成，请重试')
        : task.status === 'cancelled'
          ? '已取消生成'
          : task.status === 'queued'
            ? '正在等待生成，请稍候…'
            : task.status === 'running'
              ? '正在生成文案，请稍候…'
              : '',
      createdAt: task.createdAt,
      finishedAt: task.finishedAt,
    };
  }
  async create(
    entryCode: string,
    requestId: string,
    token: string,
    traceId?: string,
  ) {
    const accessHash = this.hash(token);
    const entry = await this.entry(entryCode);
    const id = randomUUID();
    const task = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(17290511)::text AS locked`;
      const existing = await tx.generationTask.findUnique({
        where: { deviceId_requestId: { deviceId: entry.id, requestId } },
      });
      if (existing) {
        if (existing.accessHash !== accessHash)
          throw new ConflictException('请求已存在，请重新发起生成');
        return existing;
      }
      if (!this.provider.available() || !buildPlatformButtons(entry.store).length) {
        throw new ServiceUnavailableException({
          code: 'AI_NOT_CONFIGURED',
          message: messages.AI_NOT_CONFIGURED,
        });
      }
      const waiting = await tx.generationTask.count({
        where: { status: { in: ['queued', 'running'] } },
      });
      if (
        waiting >=
        this.config.get<number>('AI_QUEUE_LIMIT', 20) +
          this.config.get<number>('AI_CONCURRENCY', 3)
      ) {
        throw new HttpException(
          { code: 'GENERATION_BUSY', message: '当前生成请求较多，请稍后再试' },
          429,
        );
      }
      const midnight = new Date(
        Math.floor((Date.now() + 28800000) / 86400000) * 86400000 - 28800000,
      );
      const daily = await tx.generationTask.count({
        where: { merchantId: entry.merchantId, createdAt: { gte: midnight } },
      });
      if (
        daily >=
        this.config.get<number>('AI_RATE_LIMIT_PER_MERCHANT_PER_DAY', 50)
      ) {
        throw new HttpException(
          {
            code: 'GENERATION_DAILY_LIMIT',
            message: '门店今日生成次数已达上限，请联系工作人员',
          },
          429,
        );
      }
      return tx.generationTask.create({
        data: {
          id,
          deviceId: entry.id,
          merchantId: entry.merchantId,
          storeId: entry.storeId,
          requestId,
          accessHash,
          storeName: entry.store.name,
          facts: entry.generationFacts,
          rules: entry.generationRules,
          model: this.config.get<string>('AI_MODEL', 'agnes-3.0-flash'),
          traceId,
        },
      });
    });
    return this.view(task);
  }
  private async owned(entryCode: string, id: string, token: string) {
    const entry = await this.entry(entryCode);
    const task = await this.db.generationTask.findFirst({
      where: { id, deviceId: entry.id, accessHash: this.hash(token) },
    });
    if (!task) throw new NotFoundException('生成记录不存在或无权访问');
    return task;
  }
  async read(entryCode: string, id: string, token: string) {
    return this.view(await this.owned(entryCode, id, token));
  }
  async cancel(entryCode: string, id: string, token: string) {
    const task = await this.owned(entryCode, id, token);
    await this.db.generationTask.updateMany({
      where: { id: task.id, status: { in: ['queued', 'running'] } },
      data: { status: 'cancelled', errorCode: null, finishedAt: new Date() },
    });
    this.runner.cancel(task.id);
    return this.read(entryCode, id, token);
  }
}
