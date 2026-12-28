import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';

export type TracedRequest = Request & { traceId?: string };

@Injectable()
export class TraceIdMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: TracedRequest, res: Response, next: NextFunction): void {
    const incoming = req.headers['x-trace-id'];
    const traceId =
      typeof incoming === 'string' &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(incoming)
        ? incoming
        : randomUUID();
    req.traceId = traceId;
    res.setHeader('x-trace-id', traceId);
    const started = performance.now();
    const complete = (aborted: boolean) =>
      this.logger.log({
        trace_id: traceId,
        phase: 'http_request',
        status: aborted
          ? 'aborted'
          : res.statusCode >= 400
            ? 'failed'
            : 'completed',
        method: req.method,
        route: req.route?.path ?? '<unmatched>',
        http_status: res.statusCode,
        duration_ms: Math.round(performance.now() - started),
      });
    res.once('finish', () => complete(false));
    res.once('close', () => {
      if (!res.writableFinished) complete(true);
    });
    next();
  }
}
