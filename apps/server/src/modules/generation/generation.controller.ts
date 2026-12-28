import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IsUUID } from 'class-validator';
import { PublicEntryDto } from '../entries/entries.dto.js';
import { ResourceIdDto } from '../../common/pagination.dto.js';
import { Public } from '../auth/auth.decorators.js';
import type { AuthRequest } from '../auth/auth.types.js';
import { GenerateDto, GenerationConfigDto } from './generation.dto.js';
import { GenerationService } from './generation.service.js';
import { GenerationAccessService } from './generation-access.service.js';

class TaskParam extends PublicEntryDto {
  @IsUUID() id!: string;
}

@Controller('admin/devices')
export class GenerationConfigController {
  constructor(private readonly access: GenerationAccessService) {}
  @Get(':id/generation-config')
  @Header('Cache-Control', 'no-store')
  read(@Req() req: AuthRequest, @Param() param: ResourceIdDto) {
    return this.access.read(req.user, param.id);
  }
  @Patch(':id/generation-config')
  save(
    @Req() req: AuthRequest,
    @Param() param: ResourceIdDto,
    @Body() body: GenerationConfigDto,
  ) {
    return this.access.save(req.user, param.id, body, req.traceId);
  }
}

@Public()
@UseGuards(ThrottlerGuard)
@Controller('public/entries')
export class GenerationController {
  constructor(private readonly generation: GenerationService) {}
  @Post(':entryCode/generations')
  @Header('Cache-Control', 'no-store')
  create(
    @Param() param: PublicEntryDto,
    @Body() body: GenerateDto,
    @Headers('x-generation-token') token = '',
    @Req() req: AuthRequest,
  ) {
    return this.generation.create(
      param.entryCode,
      body.requestId,
      token,
      req.traceId,
    );
  }
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  @Get(':entryCode/generations/:id')
  @Header('Cache-Control', 'no-store')
  read(@Param() param: TaskParam, @Headers('x-generation-token') token = '') {
    return this.generation.read(param.entryCode, param.id, token);
  }
  @Post(':entryCode/generations/:id/cancel')
  @Header('Cache-Control', 'no-store')
  cancel(@Param() param: TaskParam, @Headers('x-generation-token') token = '') {
    return this.generation.cancel(param.entryCode, param.id, token);
  }
}
