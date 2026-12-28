import { HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';

@Injectable()
export class AuthRateLimiter {
  private readonly buckets = new Map<
    string,
    { count: number; expires: number }
  >();
  constructor(private readonly config: ConfigService) {}

  consume(action: 'login' | 'refresh', ip: string, username?: string): void {
    const now = Date.now();
    for (const [key, value] of this.buckets)
      if (value.expires <= now) this.buckets.delete(key);
    const keys: [string, number][] = [
      [`${action}:ip:${ip}`, this.config.get<number>('AUTH_IP_LIMIT', 60)],
    ];
    if (username)
      keys.push([
        `login:user:${username}`,
        this.config.get<number>('AUTH_LOGIN_LIMIT', 10),
      ]);
    for (const [raw, limit] of keys) {
      const key = createHash('sha256').update(raw).digest('hex');
      let bucket = this.buckets.get(key);
      if (!bucket) {
        if (this.buckets.size >= 10000) this.reject();
        bucket = { count: 0, expires: now + 60000 };
        this.buckets.set(key, bucket);
      }
      if (++bucket.count > limit) this.reject();
    }
  }
  private reject(): never {
    throw new HttpException(
      { code: 'AUTH_RATE_LIMITED', message: '尝试次数过多，请稍后重试' },
      429,
    );
  }
}
