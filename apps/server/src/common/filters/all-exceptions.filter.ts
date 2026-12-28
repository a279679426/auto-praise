import {
  Catch,
  HttpException,
  HttpStatus,
  Inject,
  type ArgumentsHost,
  type ExceptionFilter,
  type LoggerService,
} from '@nestjs/common';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { TracedRequest } from '../middleware/trace-id.middleware.js';

const messages: Record<number, string> = {
  400: '请求参数不符合要求',
  401: '请先登录或重新登录',
  403: '没有执行此操作的权限',
  404: '请求的资源不存在',
  405: '不支持此请求方法',
  409: '数据发生冲突，请刷新后重试',
  413: '提交的内容过大',
  429: '操作过于频繁，请稍后重试',
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<TracedRequest>();
    const traceId = request.traceId ?? randomUUID();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    let code =
      status === 503
        ? 'SERVICE_UNAVAILABLE'
        : status >= 500
          ? 'INTERNAL_ERROR'
          : `HTTP_${status}`;
    let message = messages[status] ?? '请求处理失败，请稍后重试';
    if (status >= 500)
      message =
        status === 503
          ? '服务暂不可用，请稍后重试'
          : '服务器内部错误，请稍后重试';
    if (exception instanceof HttpException && status < 500) {
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null) {
        if (
          'code' in body &&
          typeof body.code === 'string' &&
          /^[A-Z0-9_]{1,64}$/.test(body.code)
        )
          code = body.code;
        if (
          'message' in body &&
          typeof body.message === 'string' &&
          /[\u3400-\u9fff]/.test(body.message)
        )
          message = body.message;
      }
    }
    const record = {
      trace_id: traceId,
      phase: 'http_exception',
      status: 'failed',
      http_status: status,
      method: request.method,
      route: request.route?.path ?? '<unmatched>',
      error_type:
        exception instanceof Error ? exception.name : typeof exception,
      message: exception instanceof Error ? exception.message : '未知异常',
      stack: exception instanceof Error ? exception.stack : undefined,
      cause: exception instanceof Error ? exception.cause : undefined,
    };
    if (status >= 500) this.logger.error(record);
    else this.logger.warn(record);
    if (!response.headersSent) {
      response.setHeader('x-trace-id', traceId);
      response
        .status(status)
        .json({ code, message, data: null, trace_id: traceId });
    }
  }
}
