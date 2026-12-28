import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { EntryPageDto, ResourceIdDto } from '../../common/pagination.dto.js';
import { Public } from '../auth/auth.decorators.js';
import type { AuthRequest } from '../auth/auth.types.js';
import { EntriesService } from './entries.service.js';
import { PublicEntryDto, QrCreateDto, QrStatusDto } from './entries.dto.js';

@Controller('admin/devices')
export class EntriesController {
  constructor(private readonly entries: EntriesService) {}
  @Get()
  list(@Req() req: AuthRequest, @Query() page: EntryPageDto) {
    return this.entries.list(req.user, page);
  }
  @Post()
  create(@Req() req: AuthRequest, @Body() body: QrCreateDto) {
    return this.entries.create(req.user, body, req.traceId);
  }
  @Post('store/:id')
  storeQr(@Req() req: AuthRequest, @Param() param: ResourceIdDto) {
    return this.entries.storeQr(req.user, param.id, req.traceId);
  }
  @Get(':id')
  get(@Req() req: AuthRequest, @Param() param: ResourceIdDto) {
    return this.entries.get(req.user, param.id);
  }
  @Patch(':id/status')
  status(
    @Req() req: AuthRequest,
    @Param() param: ResourceIdDto,
    @Body() body: QrStatusDto,
  ) {
    return this.entries.status(req.user, param.id, body.status, req.traceId);
  }
  @Get(':id/qrcode')
  @Header('Cache-Control', 'no-store')
  async image(
    @Req() req: AuthRequest,
    @Param() param: ResourceIdDto,
    @Res() response: Response,
  ) {
    const image = await this.entries.image(req.user, param.id);
    response
      .type('image/png')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="${image.fileName}"`,
      );
    response.send(image.buffer);
  }
}

@Public()
@UseGuards(ThrottlerGuard)
@Controller('public/entries')
export class PublicEntriesController {
  constructor(private readonly entries: EntriesService) {}
  @Get(':entryCode')
  @Header('Cache-Control', 'no-store')
  entry(@Param() param: PublicEntryDto) {
    return this.entries.publicEntry(param.entryCode);
  }
}
