import { AgnesProvider } from '../generation/agnes.provider.js';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { PrismaService } from '../../common/prisma.service.js';
import type { Device, Prisma } from '../../generated/prisma/client.js';
import { DataScopeService } from '../auth/data-scope.service.js';
import type { Principal } from '../auth/auth.types.js';
import { requestIdentity } from '../workspace/workspace.service.js';
import type { QrCreateDto } from './entries.dto.js';
import type { EntryPageDto } from '../../common/pagination.dto.js';
import { buildPlatformButtons } from '../workspace/review-url.js';

const detail = {
  id: true,
  deviceNo: true,
  sourceLabel: true,
  entryCode: true,
  status: true,
  merchantId: true,
  storeId: true,
  createdAt: true,
  generationEnabled: true,
  store: { select: { name: true } },
} as const;
type Entry = Prisma.DeviceGetPayload<{ select: typeof detail }>;

@Injectable()
export class EntriesService {
  constructor(
    private readonly db: PrismaService,
    private readonly scope: DataScopeService,
    private readonly config: ConfigService,
    private readonly provider: AgnesProvider,
  ) {}
  private where(user: Principal): Prisma.DeviceWhereInput {
    return {
      type: 'qr',
      ...(user.role === 'platform_admin'
        ? {}
        : { merchantId: user.merchantId ?? '__none__' }),
      store: { is: this.scope.stores(user) },
    };
  }
  private view(entry: Entry) {
    const url = new URL(
      `/t/${entry.entryCode}`,
      this.config.getOrThrow<string>('APP_BASE_URL'),
    );
    const access = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(
      url.hostname,
    )
      ? 'local'
      : url.protocol === 'https:'
        ? 'public'
        : 'network';
    return {
      id: entry.id,
      deviceNo: entry.deviceNo,
      name: entry.sourceLabel ?? '二维码',
      storeId: entry.storeId,
      storeName: entry.store.name,
      status: entry.status,
      url: url.href,
      access,
      createdAt: entry.createdAt,
      generationEnabled: entry.generationEnabled,
    };
  }
  private async authorized(user: Principal, id: string) {
    const entry = await this.db.device.findFirst({
      where: { AND: [this.where(user), { id }] },
      select: detail,
    });
    if (!entry) throw new ForbiddenException('无权访问该二维码或门店不可用');
    return entry;
  }
  async list(user: Principal, page: EntryPageDto) {
    const base: Prisma.DeviceWhereInput = {
      ...this.where(user), storeId: page.storeId,
      ...(page.search && { OR: [
        { sourceLabel: { contains: page.search, mode: 'insensitive' } },
        { deviceNo: { contains: page.search, mode: 'insensitive' } },
      ] }),
    };
    const where = { ...base, status: page.status };
    const [items, total, groups] = await this.db.$transaction([
      this.db.device.findMany({
        where,
        select: detail,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: page.pageSize,
        skip: (page.page - 1) * page.pageSize,
      }),
      this.db.device.count({ where }),
      this.db.device.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    ], { isolationLevel: 'RepeatableRead' });
    const active = groups.find((group) => group.status === 'active')?._count._all ?? 0;
    const disabled = groups.find((group) => group.status === 'disabled')?._count._all ?? 0;
    return {
      items: items.map((item) => this.view(item)),
      total,
      page: page.page,
      pageSize: page.pageSize,
      summary: { total: active + disabled, active, disabled },
    };
  }
  async get(user: Principal, id: string) {
    return this.view(await this.authorized(user, id));
  }
  async storeQr(user: Principal, storeId: string, traceId?: string) {
    return this.create(user, { storeId, name: '门店二维码', requestId: storeId }, traceId, true);
  }
  async create(user: Principal, input: QrCreateDto, traceId?: string, reuseStoreQr = false) {
    const store = await this.db.store.findFirst({
      where: {
        AND: [
          this.scope.stores(user),
          {
            id: input.storeId,
            status: 'active',
            merchant: { is: { status: 'active' } },
          },
        ],
      },
      select: { id: true, merchantId: true },
    });
    if (!store) throw new ForbiddenException('门店不可用或无权操作');
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${store.id} FOR UPDATE`;
      if (reuseStoreQr) {
        const existing = await tx.device.findFirst({
          where: { storeId: store.id, merchantId: store.merchantId, type: 'qr' },
          orderBy: [{ status: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          select: detail,
        });
        if (existing) return existing;
      }
      const id = reuseStoreQr
        ? requestIdentity('store_qr', store.merchantId, store.id)
        : requestIdentity('qr', user.id, input.requestId);
      const created = await tx.device.createMany({
        data: [
          {
            id,
            deviceNo: id.toUpperCase(),
            type: 'qr',
            merchantId: store.merchantId,
            storeId: store.id,
            entryCode: randomBytes(18).toString('base64url'),
            sourceLabel: input.name,
          },
        ],
        skipDuplicates: true,
      });
      const entry = await tx.device.findUniqueOrThrow({
        where: { id },
        select: detail,
      });
      if (entry.storeId !== store.id || entry.sourceLabel !== input.name)
        throw new ConflictException('请求已处理，请重新打开表单后提交');
      if (created.count)
        await tx.auditLog.create({
          data: {
            userId: user.id,
            merchantId: store.merchantId,
            traceId,
            action: 'qr.create',
            target: id,
          },
        });
      return entry;
    });
    return this.view(result);
  }
  async status(
    user: Principal,
    id: string,
    status: Device['status'],
    traceId?: string,
  ) {
    const entry = await this.authorized(user, id);
    const result = await this.db.$transaction(async (tx) => {
      const updated = await tx.device.update({
        where: { id },
        data: { status },
        select: detail,
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          merchantId: entry.merchantId,
          traceId,
          action: 'qr.status',
          target: id,
          after: { status },
        },
      });
      return updated;
    });
    return this.view(result);
  }
  async image(user: Principal, id: string) {
    const entry = await this.authorized(user, id);
    return {
      buffer: await QRCode.toBuffer(this.view(entry).url, {
        width: 768,
        margin: 4,
        errorCorrectionLevel: 'M',
      }),
      fileName: `${entry.deviceNo}.png`,
    };
  }
  async publicEntry(entryCode: string) {
    const entry = await this.db.device.findUnique({
      where: { entryCode },
      select: {
        type: true,
        status: true,
        merchantId: true,
        merchant: { select: { status: true } },
        store: {
          select: {
            name: true,
            status: true,
            merchantId: true,
            meituanReviewUrl: true,
            dianpingReviewUrl: true,
            defaultPlatform: true,
          },
        },
      },
    });
    if (
      !entry ||
      entry.type !== 'qr' ||
      entry.status !== 'active' ||
      entry.store.status !== 'active' ||
      entry.merchant.status !== 'active' ||
      entry.merchantId !== entry.store.merchantId
    ) {
      throw new NotFoundException('入口不存在或已停用，请联系门店工作人员');
    }
    const platforms = buildPlatformButtons(entry.store);
    const ready = platforms.length > 0 && this.provider.available();
    return {
      storeName: entry.store.name,
      status: ready ? ('ready' as const) : ('setup_required' as const),
      defaultPlatform: entry.store.defaultPlatform ?? null,
      platforms,
    };
  }
}
