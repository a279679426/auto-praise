import {
  BadRequestException,
  RequestMethod,
  ValidationPipe,
  HttpException,
  type INestApplication,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import helmet from 'helmet';
import { json, type Request, type Response, type NextFunction } from 'express';

export function configureApplication(app: INestApplication): void {
  const config = app.get(ConfigService);
  const terminalPrefix =
    '/' +
    config.get<string>('API_PREFIX', '/api').replace(/^\/+|\/+$/g, '') +
    '/nfc-terminal';
  const terminalJson = json({ limit: '1mb' });
  // Keep a distinct middleware name: Nest detects its global JSON parser by function name.
  app.use(
    terminalPrefix,
    (req: Request, res: Response, next: NextFunction) =>
      terminalJson(req, res, next),
    (error: unknown, _req: Request, _res: Response, next: NextFunction) => {
      if (!error) return next();
      const status =
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        error.status === 413
          ? 413
          : 400;
      next(
        new HttpException(
          {
            code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
            message: status === 413 ? '提交的内容过大' : '请求参数不符合要求',
          },
          status,
        ),
      );
    },
  );
  // 反向代理（如 Nginx/Caddy 终止 TLS）下需信任代理，才能正确识别
  // X-Forwarded-Proto/Host，从而判定 HTTPS、生成 Secure Cookie 与同源校验。
  const trustProxy = config.get<string>('TRUST_PROXY', '1');
  if (trustProxy !== 'false') {
    const value = trustProxy === 'true' ? true : trustProxy;
    app.getHttpAdapter().getInstance().set('trust proxy', value);
  }
  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", 'data:', 'blob:'],
          // 不强制把 HTTP 资源升级为 HTTPS：当站点经 HTTP 直连（内网/本机）或
          // 反向代理尚未配好证书时，避免浏览器把同源资源请求升级到无效的 HTTPS
          // 造成 ERR_CERT_COMMON_NAME_INVALID 与白屏。HTTPS 部署由反代保证。
          upgradeInsecureRequests: null,
        },
      },
      crossOriginOpenerPolicy: false,
      originAgentCluster: false,
    }),
  );
  const prefix = config
    .get<string>('API_PREFIX', '/api')
    .replace(/^\/+|\/+$/g, '');
  app.setGlobalPrefix(prefix, {
    exclude: [
      { path: '/', method: RequestMethod.GET },
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: () =>
        new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: '请求参数不符合要求',
        }),
    }),
  );
  const origins = config
    .get<string>('CORS_ORIGINS', '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (origins.length) app.enableCors({ origin: origins });
}
