import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../common/prisma.service.js';
import { DataScopeService } from '../auth/data-scope.service.js';
import type { Principal } from '../auth/auth.types.js';
import { AgnesProvider } from './agnes.provider.js';
import type { GenerationConfigDto } from './generation.dto.js';

@Injectable()
export class GenerationAccessService {
  constructor(
    private readonly db: PrismaService,
    private readonly scope: DataScopeService,
    private readonly provider: AgnesProvider,
    private readonly config: ConfigService,
  ) {}
  private async device(user: Principal, id: string) {
    const device = await this.db.device.findFirst({
      where: {
        id,
        type: 'qr',
        store: { is: this.scope.stores(user) },
        ...(user.role === 'platform_admin'
          ? {}
          : { merchantId: user.merchantId ?? '__none__' }),
      },
    });
    if (!device) throw new ForbiddenException('无权配置此二维码');
    return device;
  }
  async read(user: Principal, id: string) {
    const device = await this.device(user, id);
    return {
      enabled: device.generationEnabled,
      facts: device.generationFacts,
      rules: device.generationRules,
      providerReady: this.provider.available(),
      model: this.config.get<string>('AI_MODEL', 'agnes-3.0-flash'),
    };
  }
  async save(
    user: Principal,
    id: string,
    input: GenerationConfigDto,
    traceId?: string,
  ) {
    const device = await this.device(user, id);
    if (input.enabled && input.facts.trim().length < 5)
      throw new BadRequestException('请填写至少5个字的已确认门店事实');
    await this.db.$transaction(async (tx) => {
      await tx.device.update({
        where: { id },
        data: {
          generationEnabled: input.enabled,
          generationFacts: input.facts,
          generationRules: input.rules,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          merchantId: device.merchantId,
          traceId,
          action: 'generation.configure',
          target: id,
        },
      });
    });
    return this.read(user, id);
  }
}
