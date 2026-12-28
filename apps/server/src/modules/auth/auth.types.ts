import type { Request } from 'express';
import type { Prisma, Role } from '../../generated/prisma/client.js';

export const identityInclude = {
  merchant: { select: { status: true, updatedAt: true } },
  storeScopes: {
    include: {
      store: { select: { id: true, merchantId: true, status: true } },
    },
  },
} as const;
export type Identity = Prisma.UserGetPayload<{
  include: typeof identityInclude;
}>;
export interface Principal {
  id: string;
  username: string;
  role: Role;
  merchantId: string | null;
  storeIds: string[];
  sessionId: string;
}
export type AuthRequest = Request & { user: Principal; traceId?: string };

export function isActiveIdentity(user: Identity): boolean {
  return (
    user.status === 'active' &&
    (user.role === 'platform_admin'
      ? user.merchantId === null
      : !!user.merchantId && user.merchant?.status === 'active')
  );
}
export function principalOf(user: Identity, sessionId: string): Principal {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    merchantId: user.merchantId,
    sessionId,
    storeIds: user.storeScopes
      .filter(
        (scope) =>
          scope.store.merchantId === user.merchantId &&
          scope.store.status === 'active',
      )
      .map((scope) => scope.storeId),
  };
}
