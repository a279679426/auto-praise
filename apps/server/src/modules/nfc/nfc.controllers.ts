import {
  Body,
  Controller,
  Get,
  Post,
  HttpCode,
  Param,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { AuthRequest } from '../auth/auth.types.js';
import { Public } from '../auth/auth.decorators.js';
import { NfcAdmin } from './nfc-admin.js';
import { NfcIdentity } from './nfc-identity.js';
import { NfcExecution } from './nfc-execution.js';
import { NfcLimiter } from './nfc-limiter.js';
import { NfcCards } from './nfc-cards.js';
import { check, fail } from './nfc-common.js';
import type * as C from './nfc-contract.js';
function resource(value: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value))
    fail('VALIDATION_ERROR', '资源编号无效', 400);
  return value;
}

@Controller('admin/nfc')
@UseGuards(NfcLimiter)
export class NfcAdminController {
  constructor(
    private readonly admin: NfcAdmin,
    private readonly identity: NfcIdentity,
    private readonly cards: NfcCards,
  ) {}
  @Post('pairings/confirm')
  @HttpCode(200)
  confirm(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.identity.confirm(
      r.user,
      check<C.PairConfirm>('PairConfirm', b),
    );
  }
  @Get('terminals')
  terminals(@Req() r: AuthRequest, @Query() q: Record<string, unknown>) {
    return this.admin.list(r.user, 'terminals', q);
  }
  @Get('detections')
  detections(@Req() r: AuthRequest, @Query() q: Record<string, unknown>) {
    return this.cards.list(r.user, this.admin.query(r.user, q, 'detections'));
  }
  @Post('cards/:uid/write')
  @HttpCode(201)
  editCard(@Req() r: AuthRequest, @Param('uid') uid: string, @Body() body: unknown) {
    return this.cards.edit(r.user, uid, body);
  }
  @Get('terminals/:terminalId')
  terminal(@Req() r: AuthRequest, @Param('terminalId') p: string) {
    return this.admin.detail(r.user, 'terminals', resource(p));
  }
  @Post('terminals/:terminalId/revoke')
  @HttpCode(200)
  revoke(
    @Req() r: AuthRequest,
    @Param('terminalId') p: string,
    @Body() b: unknown,
  ) {
    return this.identity.revoke(
      r.user,
      resource(p),
      check<C.ReasonAction>('ReasonAction', b),
    );
  }
  @Get('tasks')
  tasks(@Req() r: AuthRequest, @Query() q: Record<string, unknown>) {
    return this.admin.list(r.user, 'tasks', q);
  }
  @Post('tasks')
  @HttpCode(201)
  createTask(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.admin.createTask(r.user, check<C.TaskInput>('TaskInput', b));
  }
  @Get('tasks/:taskId')
  task(@Req() r: AuthRequest, @Param('taskId') p: string) {
    return this.admin.detail(r.user, 'tasks', resource(p));
  }
  @Get('tasks/:taskId/evidence')
  evidence(@Req() r: AuthRequest, @Param('taskId') p: string) {
    return this.admin.detail(r.user, 'evidence', resource(p));
  }
  @Get('tasks/:taskId/recovery-options')
  recoveryOptions(@Req() r: AuthRequest, @Param('taskId') p: string) {
    return this.admin.recoveryOptions(r.user, resource(p));
  }
  @Post('tasks/:taskId/cancel')
  @HttpCode(200)
  cancelTask(
    @Req() r: AuthRequest,
    @Param('taskId') p: string,
    @Body() b: unknown,
  ) {
    return this.admin.changeTask(
      r.user,
      resource(p),
      'cancel',
      check<C.ReasonAction>('ReasonAction', b),
    );
  }
  @Post('tasks/:taskId/retry')
  @HttpCode(200)
  retryTask(
    @Req() r: AuthRequest,
    @Param('taskId') p: string,
    @Body() b: unknown,
  ) {
    return this.admin.changeTask(
      r.user,
      resource(p),
      'retry',
      check<C.ReasonAction>('ReasonAction', b),
    );
  }
  @Post('tasks/:taskId/resolve')
  @HttpCode(200)
  resolve(
    @Req() r: AuthRequest,
    @Param('taskId') p: string,
    @Body() b: unknown,
  ) {
    return this.admin.resolve(
      r.user,
      resource(p),
      check<C.Resolution>('Resolution', b),
    );
  }
  @Get('batches')
  batches(@Req() r: AuthRequest, @Query() q: Record<string, unknown>) {
    return this.admin.list(r.user, 'batches', q);
  }
  @Get('batches/:batchId')
  batch(@Req() r: AuthRequest, @Param('batchId') p: string) {
    return this.admin.detail(r.user, 'batches', resource(p));
  }
  @Post('batches')
  @HttpCode(201)
  createBatch(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.admin.confirmBatch(
      r.user,
      check<C.BatchConfirm>('BatchConfirm', b),
    );
  }
  @Post('batches/validate')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 2 * 1024 * 1024,
        files: 1,
        fields: 1,
        parts: 2,
        fieldSize: 16384,
      },
    }),
  )
  validate(
    @Req() r: AuthRequest,
    @UploadedFile() file: { originalname: string; buffer: Buffer } | undefined,
    @Body() b: Record<string, unknown>,
  ) {
    if (!file || Object.keys(b).some((k) => k !== 'metadata'))
      fail('VALIDATION_ERROR', '请选择文件并填写导入信息', 400);
    let metadata: unknown;
    try {
      metadata = JSON.parse(String(b.metadata));
    } catch {
      fail('VALIDATION_ERROR', '导入信息格式错误', 400);
    }
    return this.admin.validate(
      r.user,
      check<C.ImportMetadata>('ImportMetadata', metadata),
      file,
    );
  }
  @Post('batches/:batchId/pause')
  @HttpCode(200)
  pause(
    @Req() r: AuthRequest,
    @Param('batchId') p: string,
    @Body() b: unknown,
  ) {
    return this.admin.changeBatch(
      r.user,
      resource(p),
      'pause',
      check<C.EmptyAction>('EmptyAction', b),
    );
  }
  @Post('batches/:batchId/resume')
  @HttpCode(200)
  resume(
    @Req() r: AuthRequest,
    @Param('batchId') p: string,
    @Body() b: unknown,
  ) {
    return this.admin.changeBatch(
      r.user,
      resource(p),
      'resume',
      check<C.EmptyAction>('EmptyAction', b),
    );
  }
  @Post('batches/:batchId/cancel')
  @HttpCode(200)
  cancelBatch(
    @Req() r: AuthRequest,
    @Param('batchId') p: string,
    @Body() b: unknown,
  ) {
    return this.admin.changeBatch(
      r.user,
      resource(p),
      'cancel',
      check<C.ReasonAction>('ReasonAction', b),
    );
  }
}

@Public()
@Controller('nfc-terminal')
@UseGuards(NfcLimiter)
export class NfcTerminalController {
  constructor(
    private readonly identity: NfcIdentity,
    private readonly execution: NfcExecution,
    private readonly cards: NfcCards,
  ) {}
  @Post('pairing-sessions')
  @HttpCode(201)
  start(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.identity.start(
      check<C.PairStart>('PairStart', b),
      r.ip ?? 'unknown',
    );
  }
  @Post('pairing-sessions/complete')
  @HttpCode(200)
  complete(@Body() b: unknown) {
    return this.identity.complete(check<C.PairComplete>('PairComplete', b));
  }
  @Post('credentials/rotate')
  @HttpCode(200)
  rotate(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.identity.rotate(
      r.headers.authorization,
      check<C.Rotate>('Rotate', b),
    );
  }
  @Post('heartbeat')
  @HttpCode(200)
  heartbeat(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.execution.heartbeat(
      r.headers.authorization,
      check<C.Heartbeat>('Heartbeat', b),
    );
  }
  @Post('tasks/claim')
  @HttpCode(200)
  claim(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.execution.claim(
      r.headers.authorization,
      check<C.Claim>('Claim', b),
    );
  }
  @Post('cards/presence')
  @HttpCode(200)
  presence(@Req() r: AuthRequest, @Body() body: unknown) {
    return this.cards.presence(r.headers.authorization, body);
  }
  @Post('cards/:sessionId/claim')
  @HttpCode(200)
  claimCard(@Req() r: AuthRequest, @Param('sessionId') sessionId: string, @Body() body: unknown) {
    return this.execution.claim(r.headers.authorization, check<C.Claim>('Claim', body), resource(sessionId));
  }
  @Post('attempts/:attemptId/authorize-write')
  @HttpCode(200)
  authorize(
    @Req() r: AuthRequest,
    @Param('attemptId') p: string,
    @Body() b: unknown,
  ) {
    return this.execution.authorize(
      r.headers.authorization,
      resource(p),
      check<C.AuthorizeWrite>('AuthorizeWrite', b),
    );
  }
  @Post('attempts/:attemptId/events')
  @HttpCode(200)
  events(
    @Req() r: AuthRequest,
    @Param('attemptId') p: string,
    @Body() b: unknown,
  ) {
    return this.execution.events(
      r.headers.authorization,
      resource(p),
      check<C.EventBatch>('EventBatch', b),
    );
  }
  @Post('detections')
  @HttpCode(201)
  detection(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.execution.detection(
      r.headers.authorization,
      check<C.DetectionReport>('DetectionReport', b),
    );
  }
  @Get('sync')
  sync(@Req() r: AuthRequest) {
    return this.execution.sync(r.headers.authorization);
  }
  @Get('app-version')
  version(@Req() r: AuthRequest) {
    return this.execution.version(r.headers.authorization);
  }
}
