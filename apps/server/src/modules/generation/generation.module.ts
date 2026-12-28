import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module.js';
import { AgnesProvider } from './agnes.provider.js';
import { GenerationService } from './generation.service.js';
import { GenerationAccessService } from './generation-access.service.js';
import { GenerationRunner } from './generation-runner.service.js';
import {
  GenerationConfigController,
  GenerationController,
} from './generation.controller.js';

@Module({
  imports: [
    AuthModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: 60000,
          limit: config.get<number>('PUBLIC_RATE_LIMIT_PER_MINUTE', 60),
        },
      ],
    }),
  ],
  providers: [
    AgnesProvider,
    GenerationService,
    GenerationAccessService,
    GenerationRunner,
  ],
  controllers: [GenerationConfigController, GenerationController],
  exports: [AgnesProvider],
})
export class GenerationModule {}
