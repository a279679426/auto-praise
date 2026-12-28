import { Controller, Get, Redirect } from '@nestjs/common';
import { Public } from './modules/auth/auth.decorators.js';

@Controller()
@Public()
export class AppController {
  @Get()
  @Redirect()
  index() {
    return { url: '/admin/', statusCode: 302 };
  }
  @Get('health')
  health() {
    return { status: 'ok', checks: { process: 'up' } };
  }
}
