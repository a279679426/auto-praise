import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { AuthRequest } from '../auth/auth.types.js';
import { fail, hash } from './nfc-common.js';

@Injectable()
export class NfcLimiter implements CanActivate {
  private readonly windows = new Map<
    string,
    { expires: number; count: number }
  >();
  allow(owner: string, kind: string, limit: number, period = 60000) {
    const now = Date.now();
    const key = hash(owner + ':' + kind);
    let current = this.windows.get(key);
    if (!current || current.expires <= now) {
      for (const [k, v] of this.windows)
        if (v.expires <= now) this.windows.delete(k);
      if (this.windows.size >= 10000)
        fail('RATE_LIMIT', '操作过于频繁，请稍后重试', 429);
      current = { expires: now + period, count: 0 };
      this.windows.set(key, current);
    }
    if (++current.count > limit)
      fail('RATE_LIMIT', '操作过于频繁，请稍后重试', 429);
  }
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const path = String(req.route?.path ?? '');
    const pairing = /pairing/.test(path);
    this.allow(
      req.user?.id ?? req.ip ?? 'unknown',
      pairing ? 'pairing' : 'nfc',
      pairing ? 30 : 600,
      pairing ? 300000 : 60000,
    );
    if (path.endsWith('pairing-sessions'))
      this.allow(req.ip ?? 'unknown', 'pair-start', 10, 300000);
    if (path.endsWith('batches/validate'))
      this.allow(req.user?.id ?? req.ip ?? 'unknown', 'import', 10);
    return true;
  }
}
