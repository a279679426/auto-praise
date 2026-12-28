import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { SessionService } from '../session.service.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly sessions: SessionService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
      audience: 'admin',
      issuer: config.get<string>('APP_NAME', 'auto-praise'),
    });
  }
  async validate(payload: Record<string, unknown>) {
    if (
      payload.type !== 'access' ||
      typeof payload.sub !== 'string' ||
      payload.sub.length > 64 ||
      typeof payload.sid !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(payload.sid)
    ) {
      throw new UnauthorizedException('登录凭证无效');
    }
    return this.sessions.validate(payload.sid, payload.sub);
  }
}
