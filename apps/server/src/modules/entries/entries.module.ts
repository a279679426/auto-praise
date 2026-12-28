import { GenerationModule } from '../generation/generation.module.js';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module.js';
import {
  EntriesController,
  PublicEntriesController,
} from './entries.controller.js';
import { EntriesService } from './entries.service.js';

@Module({
  imports: [
    AuthModule,
    GenerationModule,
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
  controllers: [EntriesController, PublicEntriesController],
  providers: [EntriesService],
})
export class EntriesModule {}
