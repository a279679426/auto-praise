import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { PrismaService } from '../../common/prisma.service.js';
import { SessionService } from './session.service.js';
import { AuthRateLimiter } from './auth-rate-limiter.js';
import {
  identityInclude,
  isActiveIdentity,
  principalOf,
  type Principal,
} from './auth.types.js';

@Injectable()
export class AuthService {
  private readonly dummyHash = bcrypt.hashSync(randomUUID(), 12);
  constructor(
    private readonly db: PrismaService,
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
    private readonly limiter: AuthRateLimiter,
  ) {}

  private access(user: Principal) {
    return this.jwt.signAsync({
      sub: user.id,
      sid: user.sessionId,
      type: 'access',
      jti: randomUUID(),
    });
  }
  publicUser(user: Principal) {
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      merchantId: user.merchantId,
      storeIds: user.storeIds,
    };
  }
  async login(
    username: string,
    password: string,
    ip: string,
    traceId?: string,
  ) {
    this.limiter.consume('login', ip, username);
    if (Buffer.byteLength(password, 'utf8') > 72)
      throw new BadRequestException('密码长度超出允许范围');
    const user = await this.db.user.findUnique({
      where: { username },
      include: identityInclude,
    });
    const valid = await bcrypt.compare(
      password,
      user?.passwordHash ?? this.dummyHash,
    );
    if (!user || !valid || !isActiveIdentity(user)) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: '用户名或密码错误，或账号不可用',
      });
    }
    const session = await this.sessions.create(user, traceId);
    const principal = principalOf(user, session.id);
    return {
      accessToken: await this.access(principal),
      refreshToken: session.refreshToken,
      user: this.publicUser(principal),
    };
  }
  async refresh(refreshToken: string, ip: string, traceId?: string) {
    this.limiter.consume('refresh', ip);
    const result = await this.sessions.rotate(refreshToken, traceId);
    return {
      accessToken: await this.access(result.principal),
      refreshToken: result.refreshToken,
      user: this.publicUser(result.principal),
    };
  }
  async logout(user: Principal, traceId?: string) {
    await this.sessions.revoke(
      user.sessionId,
      user.id,
      user.merchantId,
      traceId,
    );
    return { message: '已退出登录' };
  }
}
