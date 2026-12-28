import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma.service.js';
import type { Principal } from './auth.types.js';

@Injectable()
export class DataScopeService {
  constructor(private readonly db: PrismaService) {}
  stores(user: Principal): Prisma.StoreWhereInput {
    if (user.role === 'platform_admin') return {};
    if (!user.merchantId) throw new ForbiddenException('账号未关联商家');
    return user.role === 'merchant_admin'
      ? { merchantId: user.merchantId }
      : {
          merchantId: user.merchantId,
          id: { in: user.storeIds },
          status: 'active',
        };
  }
  async store(user: Principal, id: string) {
    const result = await this.db.store.findFirst({
      where: { AND: [this.stores(user), { id }] },
      select: {
        id: true,
        merchantId: true,
        name: true,
        status: true,
        defaultPlatform: true,
        meituanReviewUrl: true,
        dianpingReviewUrl: true,
      },
    });
    if (!result) throw new ForbiddenException('无权访问该门店或门店不可用');
    return result;
  }
}
