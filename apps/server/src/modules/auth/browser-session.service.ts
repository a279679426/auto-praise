import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { tokenTtlSeconds } from '../../common/token-ttl.js';

@Injectable()
export class BrowserSessionService {
  readonly cookieName = 'auto_praise_refresh';
  private readonly logger = new Logger(BrowserSessionService.name);
  constructor(private readonly config: ConfigService) {}
  isBrowser(request: Request): boolean {
    return request.headers['x-client-type'] === 'browser';
  }
  verifyOrigin(request: Request): void {
    const configuredBase = this.config.getOrThrow<string>('APP_BASE_URL');
    const expected = new URL(configuredBase).origin;
    const origin = request.headers.origin;
    const loopback = (value: string | undefined) =>
      !!value && ['localhost', '127.0.0.1', '[::1]'].includes(value.toLowerCase());
    const hostName = (value: string) =>
      value.startsWith('[') ? value.slice(1, value.indexOf(']')) : value.split(':')[0];
    let originUrl: URL | null = null;
    try {
      originUrl = origin ? new URL(origin) : null;
    } catch {
      throw new ForbiddenException(
        '请求来源不符合登录安全要求，请从后台页面操作',
      );
    }
    const requestHost = request.hostname;
    // 同源访问（origin 等于本次请求的协议+主机）一律放行，用于本机/直连场景；
    // 跨站来源仍被拒绝，保留 CSRF 防护。
    const requestHostHeader = request.get('host');
    const requestOrigin = `${request.protocol}://${requestHostHeader}`;
    const sameOrigin = originUrl !== null && originUrl.origin === requestOrigin;
    // 反代可能改写协议或 Host；只要 Origin 的主机与本次请求主机一致也放行。
    const hostMatches =
      originUrl !== null &&
      !!requestHostHeader &&
      originUrl.hostname.toLowerCase() === hostName(requestHostHeader).toLowerCase();
    const serverLocal =
      originUrl !== null &&
      request.protocol === 'http' &&
      loopback(originUrl.hostname) &&
      loopback(requestHost.split(':')[0]);
    if (origin !== expected && !sameOrigin && !hostMatches && !serverLocal) {
      this.logger.warn(
        `Login origin rejected: origin=${origin ?? '(none)'} expected=${expected} requestHost=${requestHostHeader ?? '(none)'} protocol=${request.protocol} x-forwarded-proto=${request.headers['x-forwarded-proto'] ?? '(none)'}`,
      );
      throw new ForbiddenException(
        `请求来源不符合登录安全要求（当前页面需为 ${expected}），请从后台页面操作`,
      );
    }
  }
  private options(request: Request) {
    const prefix = this.config
      .get<string>('API_PREFIX', '/api')
      .replace(/^\/+|\/+$/g, '');
    const forwarded =
      typeof request.headers['x-forwarded-proto'] === 'string'
        ? request.headers['x-forwarded-proto'].split(',')[0].trim()
        : '';
    return {
      httpOnly: true,
      sameSite: 'strict' as const,
      path: `/${prefix}/admin/auth`,
      // 仅在当前请求实际为 HTTPS 时标记 Secure，兼容服务器本机/内网 HTTP 直连。
      secure: request.secure || forwarded === 'https',
    };
  }
  read(request: Request): string {
    const value = request.headers.cookie
      ?.split(';')
      .map((item) => item.trim())
      .find((item) => item.startsWith(this.cookieName + '='))
      ?.slice(this.cookieName.length + 1);
    return value ?? '';
  }
  write(response: Response, refreshToken: string): void {
    response.cookie(this.cookieName, refreshToken, {
      ...this.options(response.req),
      maxAge:
        tokenTtlSeconds(this.config.get<string>('JWT_REFRESH_TTL', '7d')) *
        1000,
    });
  }
  clear(response: Response): void {
    response.clearCookie(this.cookieName, this.options(response.req));
  }
}
