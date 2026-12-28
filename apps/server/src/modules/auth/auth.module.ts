import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { tokenTtlSeconds } from '../../common/token-ttl.js';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { SessionService } from './session.service.js';
import { AuthRateLimiter } from './auth-rate-limiter.js';
import { AdminReadController } from './admin-read.controller.js';
import { DataScopeService } from './data-scope.service.js';
import { BrowserSessionService } from './browser-session.service.js';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          algorithm: 'HS256',
          issuer: config.get<string>('APP_NAME', 'auto-praise'),
          audience: 'admin',
          expiresIn: tokenTtlSeconds(
            config.get<string>('JWT_ACCESS_TTL', '15m'),
          ),
        },
      }),
    }),
  ],
  providers: [
    AuthService,
    JwtStrategy,
    SessionService,
    AuthRateLimiter,
    DataScopeService,
    BrowserSessionService,
  ],
  controllers: [AuthController, AdminReadController],
  exports: [SessionService, DataScopeService],
})
export class AuthModule {}
