import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { Public } from '../modules/auth/auth.decorators.js';

@Public()
@Controller('health')
export class ReadinessController {
  constructor(private readonly db: PrismaService) {}
  @Get('ready')
  async ready() {
    try {
      await this.db.$queryRaw`SELECT "id" FROM "AuthSession" LIMIT 0`;
    } catch (error) {
      throw new ServiceUnavailableException(
        {
          code: 'DATABASE_UNAVAILABLE',
          message: '数据库暂不可用，请稍后重试',
        },
        { cause: error },
      );
    }
    return { status: 'ok', checks: { process: 'up', database: 'up' } };
  }
}
