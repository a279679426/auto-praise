import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { FilteredPageDto, ResourceIdDto, StorePageDto } from '../../common/pagination.dto.js';
import { PrismaService } from '../../common/prisma.service.js';
import { Roles } from './auth.decorators.js';
import { DataScopeService } from './data-scope.service.js';
import type { AuthRequest } from './auth.types.js';

@Controller('admin')
export class AdminReadController {
  constructor(
    private readonly db: PrismaService,
    private readonly scope: DataScopeService,
  ) {}
  @Get('merchants')
  @Roles('platform_admin')
  async merchants(@Query() page: FilteredPageDto) {
    const where = {
      status: page.status,
      ...(page.search && { name: { contains: page.search, mode: 'insensitive' as const } }),
    };
    const [items, total] = await this.db.$transaction([
      this.db.merchant.findMany({
        where,
        select: { id: true, name: true, status: true, updatedAt: true, _count: { select: { stores: true } } },
        take: page.pageSize,
        skip: (page.page - 1) * page.pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.merchant.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: items.map(({ _count, ...merchant }) => ({ ...merchant, storeCount: _count.stores })), total, page: page.page, pageSize: page.pageSize };
  }
  @Get('stores')
  async stores(@Req() request: AuthRequest, @Query() page: StorePageDto) {
    const where = { AND: [this.scope.stores(request.user), {
      merchantId: page.merchantId, status: page.status,
      ...(page.search && { name: { contains: page.search, mode: 'insensitive' as const } }),
    }] };
    const [items, total] = await this.db.$transaction([
      this.db.store.findMany({
        where,
        select: {
          id: true,
          name: true,
          merchantId: true,
          status: true,
          updatedAt: true,
          meituanReviewUrl: true,
          dianpingReviewUrl: true,
          defaultPlatform: true,
          reviewLinkRequest: request.user.role !== 'store_operator',
          devices: {
            where: { type: 'qr' },
            orderBy: [{ status: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            take: 1,
            select: { id: true },
          },
          merchant: { select: { name: true } },
        },
        take: page.pageSize,
        skip: (page.page - 1) * page.pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.store.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return {
      items: items.map(({ merchant, devices, ...store }) => ({
        ...store,
        merchantName: merchant.name,
        qrEntryId: devices[0]?.id ?? null,
      })),
      total,
      page: page.page,
      pageSize: page.pageSize,
    };
  }
  @Get('stores/:id')
  store(@Req() request: AuthRequest, @Param() parameter: ResourceIdDto) {
    return this.scope.store(request.user, parameter.id);
  }
}
