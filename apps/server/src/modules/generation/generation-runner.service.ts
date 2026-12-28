import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma.service.js';
import type { GenerationTask } from '../../generated/prisma/client.js';
import { AgnesProvider, ProviderFailure } from './agnes.provider.js';

@Injectable()
export class GenerationRunner
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('Generation');
  private readonly active = new Map<
    string,
    { controller: AbortController; promise: Promise<void> }
  >();
  private starts: number[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private dispatch?: Promise<void>;
  private pumping = false;
  private closing = false;
  constructor(
    private readonly db: PrismaService,
    private readonly provider: AgnesProvider,
    private readonly config: ConfigService,
  ) {}
  async onApplicationBootstrap() {
    // 当前明确为单进程部署；重启不能将未知外部执行结果自动重发。
    await this.db.generationTask.updateMany({
      where: { status: 'running' },
      data: {
        status: 'interrupted',
        errorCode: 'SERVICE_RESTARTED',
        finishedAt: new Date(),
      },
    });
    this.timer = setInterval(() => {
      if (this.dispatch || this.closing) return;
      this.dispatch = this.pump()
        .catch((error: unknown) => {
          this.logger.error({
            phase: 'generation_dispatch',
            status: 'failed',
            error_type: error instanceof Error ? error.name : 'unknown',
            message: '任务调度暂不可用',
          });
        })
        .finally(() => {
          this.dispatch = undefined;
        });
    }, 250);
    this.timer.unref();
  }
  cancel(id: string) {
    this.active.get(id)?.controller.abort();
  }
  private async pump() {
    if (this.pumping || this.closing) return;
    this.pumping = true;
    try {
      const wait = this.config.get<number>('AI_WAIT_TIMEOUT_MS', 30000);
      await this.db.generationTask.updateMany({
        where: {
          status: 'queued',
          createdAt: { lt: new Date(Date.now() - wait) },
        },
        data: {
          status: 'timed_out',
          errorCode: 'WAIT_TIMEOUT',
          finishedAt: new Date(),
        },
      });
      if (this.active.size) {
        const tasks = await this.db.generationTask.findMany({
          where: { id: { in: [...this.active.keys()] }, status: 'running' },
          select: { id: true },
        });
        const running = new Set(tasks.map((task) => task.id));
        for (const [id, work] of this.active)
          if (!running.has(id)) work.controller.abort();
      }
      this.starts = this.starts.filter((time) => time > Date.now() - 60000);
      const available = Math.min(
        this.config.get<number>('AI_CONCURRENCY', 3) - this.active.size,
        this.config.get<number>('AI_REQUESTS_PER_MINUTE', 15) -
          this.starts.length,
      );
      if (available <= 0 || !this.provider.available()) return;
      const tasks = await this.db.generationTask.findMany({
        where: { status: 'queued' },
        take: available,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const task of tasks) {
        if (this.closing) break;
        const changed = await this.db.generationTask.updateMany({
          where: { id: task.id, status: 'queued' },
          data: { status: 'running', startedAt: new Date() },
        });
        if (!changed.count) continue;
        this.starts.push(Date.now());
        const controller = new AbortController();
        const promise = this.run(task, controller).finally(() =>
          this.active.delete(task.id),
        );
        this.active.set(task.id, { controller, promise });
      }
    } finally {
      this.pumping = false;
    }
  }
  private async enabled(task: GenerationTask): Promise<boolean> {
    return !!(await this.db.device.findFirst({
      where: {
        id: task.deviceId,
        merchantId: task.merchantId,
        storeId: task.storeId,
        status: 'active',
        merchant: { is: { status: 'active' } },
        store: { is: { status: 'active', merchantId: task.merchantId } },
      },
      select: { id: true },
    }));
  }
  private async run(
    task: GenerationTask,
    controller: AbortController,
  ): Promise<void> {
    const started = Date.now();
    const timer = setTimeout(
      () => controller.abort(),
      this.config.get<number>('AI_TIMEOUT_MS', 30000),
    );
    try {
      if (!(await this.enabled(task)))
        throw new ProviderFailure('ENTRY_UNAVAILABLE');
      const result = await this.provider.generate(task, controller.signal);
      if (controller.signal.aborted) throw new ProviderFailure('AI_TIMEOUT');
      if (!(await this.enabled(task)))
        throw new ProviderFailure('ENTRY_UNAVAILABLE');
      const saved = await this.db.generationTask.updateMany({
        where: { id: task.id, status: 'running' },
        data: {
          status: 'succeeded',
          result,
          errorCode: null,
          finishedAt: new Date(),
        },
      });
      if (saved.count)
        this.logger.log({
          task_id: task.id,
          trace_id: task.traceId,
          phase: 'generation',
          status: 'completed',
          duration_ms: Date.now() - started,
        });
    } catch (error) {
      const code =
        error instanceof ProviderFailure ? error.code : 'GENERATION_FAILED';
      try {
        await this.db.generationTask.updateMany({
          where: { id: task.id, status: 'running' },
          data: {
            status: code === 'AI_TIMEOUT' ? 'timed_out' : 'failed',
            errorCode: code,
            finishedAt: new Date(),
          },
        });
      } catch (databaseError) {
        this.logger.error({
          task_id: task.id,
          trace_id: task.traceId,
          phase: 'generation_persist',
          status: 'failed',
          error_type:
            databaseError instanceof Error ? databaseError.name : 'unknown',
          message: '保存生成状态失败',
        });
      }
      this.logger.warn({
        task_id: task.id,
        trace_id: task.traceId,
        phase: 'generation',
        status: 'failed',
        code,
        duration_ms: Date.now() - started,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  async onModuleDestroy() {
    this.closing = true;
    if (this.timer) clearInterval(this.timer);
    await this.dispatch;
    const ids = [...this.active.keys()];
    if (ids.length)
      await this.db.generationTask.updateMany({
        where: { id: { in: ids }, status: 'running' },
        data: {
          status: 'interrupted',
          errorCode: 'SERVICE_RESTARTED',
          finishedAt: new Date(),
        },
      });
    for (const work of this.active.values()) work.controller.abort();
    await Promise.allSettled(
      [...this.active.values()].map((work) => work.promise),
    );
  }
}
