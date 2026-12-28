import { Body, Controller, Param, Patch, Post, Req } from '@nestjs/common';
import { ResourceIdDto } from '../../common/pagination.dto.js';
import { Roles } from '../auth/auth.decorators.js';
import type { AuthRequest } from '../auth/auth.types.js';
import {
  MerchantCreateDto,
  StoreCreateDto,
  StoreUpdateDto,
  ReviewLinkDecisionDto,
} from './workspace.dto.js';
import { WorkspaceService } from './workspace.service.js';

@Controller('admin')
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}
  @Post('merchants')
  @Roles('platform_admin')
  merchant(@Body() input: MerchantCreateDto, @Req() request: AuthRequest) {
    return this.workspace.createMerchant(request.user, input, request.traceId);
  }
  @Post('stores')
  @Roles('platform_admin', 'merchant_admin')
  store(@Body() input: StoreCreateDto, @Req() request: AuthRequest) {
    return this.workspace.createStore(request.user, input, request.traceId);
  }
  @Patch('stores/:id')
  @Roles('platform_admin', 'merchant_admin')
  updateStore(
    @Param() parameter: ResourceIdDto,
    @Body() input: StoreUpdateDto,
    @Req() request: AuthRequest,
  ) {
    return this.workspace.updateStore(
      request.user,
      parameter.id,
      input,
      request.traceId,
    );
  }

  @Patch('stores/:id/review-links')
  @Roles('platform_admin')
  reviewLinks(
    @Param() parameter: ResourceIdDto,
    @Body() input: ReviewLinkDecisionDto,
    @Req() request: AuthRequest,
  ) {
    return this.workspace.decideReviewLinks(request.user, parameter.id, input, request.traceId);
  }
}
