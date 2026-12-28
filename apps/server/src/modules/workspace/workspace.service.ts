import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma.service.js';
import { DataScopeService } from '../auth/data-scope.service.js';
import type { Principal } from '../auth/auth.types.js';
import type {
  MerchantCreateDto,
  StoreCreateDto,
  StoreUpdateDto,
  ReviewLinkDecisionDto,
} from './workspace.dto.js';
import { normalizeReviewUrl } from './review-url.js';

export function requestIdentity(
  kind: string,
  userId: string,
  requestId: string,
): string {
  return (
    kind +
    '_' +
    createHash('sha256')
      .update(`${kind}:${userId}:${requestId}`)
      .digest('hex')
      .slice(0, 32)
  );
}

type ReviewSettings = Pick<StoreUpdateDto, 'meituanReviewUrl' | 'dianpingReviewUrl' | 'defaultPlatform'>;

function reviewSettings(input: ReviewSettings) {
  return {
    meituanReviewUrl: input.meituanReviewUrl ?? null,
    dianpingReviewUrl: input.dianpingReviewUrl ?? null,
    defaultPlatform: input.defaultPlatform ?? null,
  };
}

function sameSettings(a: ReviewSettings, b: ReviewSettings) {
  return a.meituanReviewUrl === b.meituanReviewUrl &&
    a.dianpingReviewUrl === b.dianpingReviewUrl && a.defaultPlatform === b.defaultPlatform;
}

const storeReviewView = {
  id: true, merchantId: true, name: true, status: true, meituanReviewUrl: true,
  dianpingReviewUrl: true, defaultPlatform: true, reviewLinkRequest: true,
} as const;

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly db: PrismaService,
    private readonly scope: DataScopeService,
  ) {}
  async createMerchant(
    user: Principal,
    input: MerchantCreateDto,
    traceId?: string,
  ) {
    const id = requestIdentity('merchant', user.id, input.requestId);
    return this.db.$transaction(async (tx) => {
      const created = await tx.merchant.createMany({
        data: [{ id, name: input.name }],
        skipDuplicates: true,
      });
      const result = await tx.merchant.findUniqueOrThrow({
        where: { id },
        select: { id: true, name: true, status: true },
      });
      if (result.name !== input.name)
        throw new ConflictException('请求已处理，请重新打开表单后提交');
      if (created.count)
        await tx.auditLog.create({
          data: {
            userId: user.id,
            traceId,
            merchantId: id,
            action: 'merchant.create',
            target: id,
          },
        });
      return result;
    });
  }
  async updateStore(
    user: Principal,
    id: string,
    input: StoreUpdateDto,
    traceId?: string,
  ) {
    if (input.name === undefined && input.meituanReviewUrl === undefined &&
        input.dianpingReviewUrl === undefined && input.defaultPlatform === undefined)
      throw new BadRequestException('请至少修改一个门店字段');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${id} FOR UPDATE`;
      const store = await tx.store.findFirst({
        where: { AND: [this.scope.stores(user), { id }] },
        include: { reviewLinkRequest: true },
      });
      if (!store) throw new ForbiddenException('无权访问该门店');
      const current = store.reviewLinkRequest;
      const effective = reviewSettings(store);
      const baseline = current?.status === 'pending' ? reviewSettings(current) : effective;
      const proposal = {
        meituanReviewUrl: input.meituanReviewUrl === undefined ? baseline.meituanReviewUrl : normalizeReviewUrl(input.meituanReviewUrl, 'meituan'),
        dianpingReviewUrl: input.dianpingReviewUrl === undefined ? baseline.dianpingReviewUrl : normalizeReviewUrl(input.dianpingReviewUrl, 'dianping'),
        defaultPlatform: input.defaultPlatform === undefined ? baseline.defaultPlatform : input.defaultPlatform,
      };
      const submitted = input.meituanReviewUrl !== undefined || input.dianpingReviewUrl !== undefined || input.defaultPlatform !== undefined;
      if (submitted && !sameSettings(proposal, baseline)) {
        if ((proposal.defaultPlatform === 'meituan' && !proposal.meituanReviewUrl) ||
            (proposal.defaultPlatform === 'dianping' && !proposal.dianpingReviewUrl))
          throw new BadRequestException('请填写默认平台的评价链接');
        const request = { ...proposal, id: randomUUID(), status: 'pending', reason: null, submittedAt: new Date() };
        await tx.storeReviewLinkRequest.upsert({
          where: { storeId: id }, create: { storeId: id, ...request }, update: request,
        });
        await tx.auditLog.create({ data: {
          userId: user.id, merchantId: store.merchantId, traceId, action: 'store.review-links.submit',
          target: id, after: { requestId: request.id, ...proposal },
        } });
      }
      if (input.name !== undefined && input.name !== store.name) {
        await tx.store.update({ where: { id }, data: { name: input.name } });
        await tx.auditLog.create({ data: {
          userId: user.id, merchantId: store.merchantId, traceId, action: 'store.update', target: id,
          before: { name: store.name }, after: { name: input.name },
        } });
      }
      return tx.store.findUniqueOrThrow({ where: { id }, select: storeReviewView });
    });
  }

  async decideReviewLinks(user: Principal, id: string, input: ReviewLinkDecisionDto, traceId?: string) {
    if (user.role !== 'platform_admin') throw new ForbiddenException('仅平台管理员可以审核评价链接');
    const reason = input.reason?.trim() || null;
    if (input.decision === 'rejected' && !reason) throw new BadRequestException('请填写驳回原因');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${id} FOR UPDATE`;
      const store = await tx.store.findUnique({ where: { id }, include: { reviewLinkRequest: true } });
      const proposal = store?.reviewLinkRequest;
      if (!store || !proposal || proposal.id !== input.requestId)
        throw new ConflictException('申请已变更，请刷新后重新审核');
      if (proposal.status === input.decision && proposal.reason === reason)
        return tx.store.findUniqueOrThrow({ where: { id }, select: storeReviewView });
      if (proposal.status !== 'pending') throw new ConflictException('该申请已处理，请刷新');
      if (input.decision === 'approved')
        await tx.store.update({ where: { id }, data: reviewSettings(proposal) });
      await tx.storeReviewLinkRequest.update({ where: { storeId: id }, data: { status: input.decision, reason } });
      await tx.auditLog.create({ data: {
        userId: user.id, merchantId: store.merchantId, traceId, action: 'store.review-links.' + input.decision,
        target: id, before: reviewSettings(store), after: { requestId: proposal.id, reason, ...reviewSettings(proposal) },
      } });
      return tx.store.findUniqueOrThrow({ where: { id }, select: storeReviewView });
    });
  }

  async createStore(user: Principal, input: StoreCreateDto, traceId?: string) {
    if (
      user.role !== 'platform_admin' &&
      input.merchantId &&
      input.merchantId !== user.merchantId
    ) {
      throw new ForbiddenException('不能为其他商家创建门店');
    }
    const merchantId =
      user.role === 'platform_admin' ? input.merchantId : user.merchantId;
    if (!merchantId) throw new BadRequestException('请先选择所属商家');
    const id = requestIdentity('store', user.id, input.requestId);
    return this.db.$transaction(async (tx) => {
      const merchant = await tx.merchant.findFirst({
        where: { id: merchantId, status: 'active' },
        select: { id: true },
      });
      if (!merchant) throw new ForbiddenException('商家不可用或无权操作');
      const created = await tx.store.createMany({
        data: [{ id, merchantId, name: input.name }],
        skipDuplicates: true,
      });
      const result = await tx.store.findUniqueOrThrow({
        where: { id },
        select: { id: true, name: true, merchantId: true, status: true },
      });
      if (result.name !== input.name || result.merchantId !== merchantId)
        throw new ConflictException('请求已处理，请重新打开表单后提交');
      if (created.count)
        await tx.auditLog.create({
          data: {
            userId: user.id,
            traceId,
            merchantId,
            action: 'store.create',
            target: id,
          },
        });
      return result;
    });
  }
}
