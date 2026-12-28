import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  HttpCode,
  Header,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthService } from './auth.service.js';
import { LoginDto, RefreshDto } from './auth.dto.js';
import { Public } from './auth.decorators.js';
import { BrowserSessionService } from './browser-session.service.js';
import type { AuthRequest } from './auth.types.js';

@Controller('admin/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly browser: BrowserSessionService,
  ) {}
  @Public()
  @Post('login')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const browser = this.browser.isBrowser(request);
    if (browser) this.browser.verifyOrigin(request);
    const result = await this.auth.login(
      dto.username,
      dto.password,
      request.ip ?? 'unknown',
      request.traceId,
    );
    if (!browser) return result;
    this.browser.write(response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }
  @Public()
  @Post('refresh')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async refresh(
    @Body() dto: RefreshDto,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const browser = this.browser.isBrowser(request);
    if (browser) this.browser.verifyOrigin(request);
    try {
      const token = browser
        ? this.browser.read(request)
        : (dto.refreshToken ?? '');
      const result = await this.auth.refresh(
        token,
        request.ip ?? 'unknown',
        request.traceId,
      );
      if (!browser) return result;
      this.browser.write(response, result.refreshToken);
      return { accessToken: result.accessToken, user: result.user };
    } catch (error) {
      if (browser && error instanceof UnauthorizedException)
        this.browser.clear(response);
      throw error;
    }
  }
  @Get('me')
  @Header('Cache-Control', 'no-store')
  me(@Req() request: AuthRequest) {
    return this.auth.publicUser(request.user);
  }
  @Post('logout')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async logout(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (this.browser.isBrowser(request)) this.browser.verifyOrigin(request);
    const result = await this.auth.logout(request.user, request.traceId);
    this.browser.clear(response);
    return result;
  }
}
