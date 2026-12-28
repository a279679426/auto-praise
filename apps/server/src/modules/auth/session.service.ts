import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma.service.js';
import { tokenTtlSeconds } from '../../common/token-ttl.js';
import {
  identityInclude,
  isActiveIdentity,
  principalOf,
  type Identity,
} from './auth.types.js';

@Injectable()
export class SessionService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private token(id: string) {
    return `${id}.${randomBytes(32).toString('base64url')}`;
  }
  private hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
  private denied(): never {
    throw new UnauthorizedException({
      code: 'INVALID_SESSION',
      message: '登录状态无效或已过期，请重新登录',
    });
  }
  private unchanged(
    session: { userVersion: Date; merchantVersion: Date | null },
    user: Identity,
  ) {
    return (
      session.userVersion.getTime() === user.updatedAt.getTime() &&
      (session.merchantVersion?.getTime() ?? null) ===
        (user.merchant?.updatedAt.getTime() ?? null)
    );
  }
  async create(user: Identity, traceId?: string) {
    const { id: userId, merchantId } = user;
    const id = randomUUID();
    const refreshToken = this.token(id);
    const expiresAt = new Date(
      Date.now() +
        tokenTtlSeconds(this.config.get<string>('JWT_REFRESH_TTL', '7d')) *
          1000,
    );
    await this.db.$transaction(async (tx) => {
      await tx.authSession.create({
        data: {
          id,
          userId,
          tokenHash: this.hash(refreshToken),
          expiresAt,
          userVersion: user.updatedAt,
          merchantVersion: user.merchant?.updatedAt ?? null,
        },
      });
      await tx.auditLog.create({
        data: { userId, merchantId, traceId, action: 'auth.login', target: id },
      });
    });
    return { id, refreshToken };
  }
  async rotate(token: string, traceId?: string) {
    if (!/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(token)) this.denied();
    const id = token.split('.')[0]!;
    const refreshToken = this.token(id);
    return this.db.$transaction(async (tx) => {
      const session = await tx.authSession.findUnique({
        where: { id },
        include: { user: { include: identityInclude } },
      });
      if (
        !session ||
        !isActiveIdentity(session.user) ||
        !this.unchanged(session, session.user)
      )
        this.denied();
      const changed = await tx.authSession.updateMany({
        where: {
          id,
          tokenHash: this.hash(token),
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { tokenHash: this.hash(refreshToken) },
      });
      if (changed.count !== 1) this.denied();
      await tx.auditLog.create({
        data: {
          userId: session.userId,
          merchantId: session.user.merchantId,
          traceId,
          action: 'auth.refresh',
          target: id,
        },
      });
      return { principal: principalOf(session.user, id), refreshToken };
    });
  }
  async validate(id: string, userId: string) {
    const session = await this.db.authSession.findUnique({
      where: { id },
      include: { user: { include: identityInclude } },
    });
    if (
      !session ||
      session.userId !== userId ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !isActiveIdentity(session.user) ||
      !this.unchanged(session, session.user)
    ) {
      this.denied();
    }
    return principalOf(session.user, id);
  }
  async revoke(
    id: string,
    userId: string,
    merchantId: string | null,
    traceId?: string,
  ) {
    await this.db.$transaction(async (tx) => {
      await tx.authSession.updateMany({
        where: { id, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          userId,
          merchantId,
          traceId,
          action: 'auth.logout',
          target: id,
        },
      });
    });
  }
}
