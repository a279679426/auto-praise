import {
  Module,
  RequestMethod,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AppController } from './app.controller.js';
import { ServeStaticModule } from '@nestjs/serve-static';
import { fileURLToPath } from 'node:url';
import { AppConfigModule } from './common/config.module.js';
import { LoggerModule } from './common/logger.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { TraceIdMiddleware } from './common/middleware/trace-id.middleware.js';
import { CommonModule } from './common/common.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from './modules/auth/guards/roles.guard.js';
import { ReadinessController } from './common/readiness.controller.js';
import { WorkspaceModule } from './modules/workspace/workspace.module.js';
import { EntriesModule } from './modules/entries/entries.module.js';
import { NfcModule } from './modules/nfc/nfc.module.js';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule,
    CommonModule,
    AuthModule,
    WorkspaceModule,
    EntriesModule,
    NfcModule,
    ServeStaticModule.forRoot(
      {
        rootPath: fileURLToPath(new URL('../../admin/dist/', import.meta.url)),
        serveRoot: '/admin',
        renderPath: '/{*path}',
        exclude: /^\/admin\/(?:assets\/|site-icon\.svg)/,
        serveStaticOptions: { index: false, dotfiles: 'deny' },
      },
      {
        rootPath: fileURLToPath(new URL('../../admin/dist/', import.meta.url)),
        serveRoot: '/t',
        renderPath: '/{*path}',
        serveStaticOptions: { index: false, dotfiles: 'deny' },
      },
    ),
  ],
  controllers: [AppController, ReadinessController],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TraceIdMiddleware)
      .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
