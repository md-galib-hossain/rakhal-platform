import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { IdempotencyService } from 'src/common/idempotency/application/idempotency.service';
import {
  ApiIdempotencyKey,
  unwrapIdempotent,
} from 'src/common/idempotency/idempotency.http';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { HealthService } from '../../application/services/health.service';
import { HealthOutcomesService } from '../../application/services/health-outcomes.service';
import { HealthPlanStatsService } from '../../application/services/health-plan-stats.service';
import { HealthRoundsService } from '../../application/services/health-rounds.service';
import {
  ApplyHealthPlanDto,
  CloseHealthCaseDto,
  CreateHealthUpdateDto,
  LogTaskTreatmentDto,
  LogTreatmentDto,
  MortalityDto,
  RecordTreatmentDto,
  RescheduleHealthTaskDto,
  SkipHealthTaskDto,
} from '../dto/case-actions.dto';
import { CreateHealthCaseDto } from '../dto/create-health-case.dto';
import { BulkCreateHealthCasesDto } from '../dto/bulk-create-health-cases.dto';
import { UpdateHealthCaseDto } from '../dto/update-health-case.dto';
import {
  ApplyPlanToAnimalsDto,
  CreateHealthPlanDto,
  UpdateHealthPlanDto,
} from '../dto/health-plan.dto';
import {
  AppliedPlansQueryDto,
  HealthOutcomesQueryDto,
  MorbidityTrendQueryDto,
  HealthPlanQueryDto,
  HealthTaskCalendarQueryDto,
  HealthTaskQueryDto,
  PlanRunsQueryDto,
  SafetyWithdrawalQueryDto,
  SickBayQueryDto,
  TreatmentLogsQueryDto,
} from '../dto/health-query.dto';
import {
  AddRoundAnimalsDto,
  RecordRoundStepDto,
  RoundGridQueryDto,
  RoundsQueryDto,
  UndoReasonDto,
} from '../dto/health-rounds.dto';
import { WithholdingQueryDto } from '../dto/health-withholding.dto';
import { HealthSummaryService } from '../../application/services/health-summary.service';
import { HealthWithholdingService } from '../../application/services/health-withholding.service';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from 'src/common/swagger/api-envelope';
import {
  HealthApplyPlanResponseDto,
  HealthBulkCasesResponseDto,
  HealthCaseDetailResponseDto,
  HealthCaseResponseDto,
  HealthCaseRowDto,
  HealthDashboardResponseDto,
  HealthLogTreatmentResponseDto,
  HealthMorbidityTrendResponseDto,
  HealthMortalityResponseDto,
  HealthOutcomesResponseDto,
  HealthPlanApplicationDto,
  HealthPlanListItemDto,
  HealthPlanRowDto,
  HealthPlanRunDto,
  HealthSickBayItemDto,
  HealthPlanWithStepsDto,
  HealthRoundAddAnimalsResponseDto,
  HealthRoundCancelResponseDto,
  HealthRoundGridDto,
  HealthRoundRecordResponseDto,
  HealthRoundRowDto,
  HealthSummaryResponseDto,
  HealthWithholdingAnimalDto,
  HealthTaskCalendarDayDto,
  HealthTaskListItemDto,
  HealthTaskResponseDto,
  HealthTaskTreatmentResponseDto,
  HealthTreatmentListItemDto,
  HealthUpdateResponseDto,
  RecordTreatmentResponseDto,
  RefreshSafetyWithdrawalsResponseDto,
  SafetyWithdrawalListItemDto,
  SafetyWithdrawalResponseDto,
  StockCheckResponseDto,
  VoidTreatmentResponseDto,
} from '../dto/health-response.dto';

/** Healthcare (PRD §13). `/api/v1/health`. Token tenancy + RBAC. */
@ApiTags('Health')
@ApiBearerAuth()
@Controller('health')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
)
export class HealthController {
  constructor(
    private readonly healthService: HealthService,
    private readonly outcomesService: HealthOutcomesService,
    private readonly planStatsService: HealthPlanStatsService,
    private readonly roundsService: HealthRoundsService,
    private readonly summaryService: HealthSummaryService,
    private readonly withholdingService: HealthWithholdingService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('dashboard')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthDashboardResponseDto)
  dashboard(@CurrentFarmId() farmId: string) {
    return this.healthService.getHealthDashboard(farmId);
  }

  /** The three numbers on top of the Healthcare screen: sick now, work waiting, animals under withholding. */
  @Get('summary')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthSummaryResponseDto)
  summary(@CurrentFarmId() farmId: string) {
    return this.summaryService.getSummary(farmId);
  }

  /** Active animals whose milk or meat is still held, one row per animal, soonest to be free first. */
  @Get('withholding')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthWithholdingAnimalDto)
  withholding(
    @CurrentFarmId() farmId: string,
    @Query() query: WithholdingQueryDto,
  ) {
    return this.withholdingService.list(farmId, query);
  }

  /** RAKHAL-467: what was the sickness, what did we do, what was the result — over the cases opened in the last
   * `days` days (default 90). */
  @Get('outcomes')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthOutcomesResponseDto)
  outcomes(
    @CurrentFarmId() farmId: string,
    @Query() query: HealthOutcomesQueryDto,
  ) {
    return this.outcomesService.getOutcomes(farmId, query.days ?? 90);
  }

  /** Sickness trend for the Insights chart: windowed, zero-filled, bucketed, with the previous window's total. */
  @Get('morbidity-trend')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthMorbidityTrendResponseDto)
  morbidityTrend(
    @CurrentFarmId() farmId: string,
    @Query() query: MorbidityTrendQueryDto,
  ) {
    return this.outcomesService.getMorbidityTrend(farmId, query.days);
  }

  @Get('sick-bay')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthSickBayItemDto)
  sickBay(@CurrentFarmId() farmId: string, @Query() query: SickBayQueryDto) {
    return this.healthService.getSickBay(farmId, query);
  }

  @Post('cases')
  @ApiEnvelopeResponse(HealthCaseResponseDto, { status: 201 })
  @RequirePermission('healthcare.report-sickness')
  @ApiIdempotencyKey()
  async createCase(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: CreateHealthCaseDto,
  ) {
    // A case has no natural key, so the key is the only guard against a queued offline report being created twice.
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'health.createCase',
        key: idempotencyKey,
        body: dto,
      },
      () => this.healthService.createHealthCase(farmId, userId, dto),
    );
    return unwrapIdempotent(res, outcome);
  }

  /** RAKHAL-469 — one condition for several animals at once (an outbreak). Same permission as the single report. */
  @Post('cases/bulk')
  @RequirePermission('healthcare.report-sickness')
  @ApiEnvelopeResponse(HealthBulkCasesResponseDto, { status: 201 })
  createCasesBulk(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: BulkCreateHealthCasesDto,
  ) {
    return this.healthService.createHealthCasesBulk(farmId, userId, dto);
  }

  @Get('treatments')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthTreatmentListItemDto)
  getTreatmentLogs(
    @CurrentFarmId() farmId: string,
    @Query() query: TreatmentLogsQueryDto,
  ) {
    return this.healthService.getTreatmentLogs(farmId, query);
  }

  @Post('treatments')
  @ApiEnvelopeResponse(RecordTreatmentResponseDto, { status: 201 })
  @RequirePermission('healthcare.log-treatment')
  recordTreatment(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: RecordTreatmentDto,
  ) {
    return this.healthService.recordTreatment(farmId, userId, dto);
  }

  /** RAKHAL-415: replaces the removed `GET /health/cases/applied` — reads the new
   * `PlanApplication`/`PlanEnrollment` tables, grouped by round. Not aliased; see
   * `HealthService#getPlanApplications`'s own doc comment. */
  @Get('plan-applications')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthPlanApplicationDto)
  getPlanApplications(
    @CurrentFarmId() farmId: string,
    @Query() query: AppliedPlansQueryDto,
  ) {
    return this.healthService.getPlanApplications(farmId, query);
  }

  @Get('cases/:id')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthCaseDetailResponseDto)
  getCase(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.healthService.getHealthCase(farmId, id);
  }

  @Patch('cases/:id')
  @ApiEnvelopeResponse(HealthCaseResponseDto)
  @RequirePermission('healthcare.update')
  updateCase(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: UpdateHealthCaseDto,
  ) {
    return this.healthService.updateHealthCase(farmId, id, dto);
  }

  @Delete('cases/:id')
  @RequirePermission('healthcare.delete')
  @ApiEnvelopeResponse(HealthCaseRowDto)
  deleteCase(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.healthService.deleteCase(farmId, userId, id);
  }

  @Post('cases/:id/apply-plan')
  @RequirePermission('healthcare.update')
  @ApiEnvelopeResponse(HealthApplyPlanResponseDto, { status: 201 })
  applyPlan(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: ApplyHealthPlanDto,
  ) {
    return this.healthService.applyHealthPlanToCase(farmId, id, dto);
  }

  @Post('cases/:id/log-treatment')
  @RequirePermission('healthcare.log-treatment')
  @ApiEnvelopeResponse(HealthLogTreatmentResponseDto, { status: 201 })
  logTreatment(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: LogTreatmentDto,
  ) {
    return this.healthService.logTreatment(farmId, userId, id, dto);
  }

  @Post('cases/:id/health-update')
  @RequirePermission('healthcare.log-treatment')
  @ApiEnvelopeResponse(HealthUpdateResponseDto, { status: 201 })
  healthUpdate(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: CreateHealthUpdateDto,
  ) {
    return this.healthService.createHealthUpdate(farmId, userId, id, dto);
  }

  @Post('cases/:id/close')
  @RequirePermission('healthcare.close-case')
  @ApiExtraModels(HealthCaseRowDto, HealthMortalityResponseDto)
  @ApiResponse({
    status: 201,
    description:
      'A recovery close returns the closed case; a MORTALITY close returns the mortality record and the case.',
    schema: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', enum: [true] },
        data: {
          oneOf: [
            { $ref: getSchemaPath(HealthCaseRowDto) },
            { $ref: getSchemaPath(HealthMortalityResponseDto) },
          ],
        },
      },
    },
  })
  closeCase(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: CloseHealthCaseDto,
  ) {
    return this.healthService.closeCase(farmId, userId, id, dto);
  }

  @Post('cases/:id/mortality')
  @RequirePermission('healthcare.close-case')
  @ApiEnvelopeResponse(HealthMortalityResponseDto, { status: 201 })
  mortality(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: MortalityDto,
  ) {
    return this.healthService.logMortality(farmId, userId, id, dto);
  }

  @Get('plans')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthPlanListItemDto)
  async getPlans(
    @CurrentFarmId() farmId: string,
    @Query() query: HealthPlanQueryDto,
  ) {
    // RAKHAL-466: every plan carries its live result (`stats`) — recovery rate / coverage rate by protocol kind
    return this.planStatsService.attach(
      farmId,
      await this.healthService.getPlans(farmId, query),
    );
  }

  @Post('plans')
  @RequirePermission('healthcare.create')
  @ApiEnvelopeResponse(HealthPlanWithStepsDto, { status: 201 })
  createPlan(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: CreateHealthPlanDto,
  ) {
    return this.healthService.createPlan(farmId, userId, dto);
  }

  @Get('plans/:id')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthPlanListItemDto)
  async getPlan(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    // MILESTONE 29d: the round sheet reads one protocol (steps + live results), archived ones included
    const plan = await this.healthService.getPlanForView(farmId, id);
    const stats = await this.planStatsService.statsFor(farmId, [plan]);
    return { ...plan, stats: stats.get(plan.id)! };
  }

  /** RAKHAL-470: the animals running one protocol (open cases / active enrollments), paged, each with progress and its
   * next open step. Declared next to `plans/:id`; the extra `/runs` segment keeps the two from colliding. */
  @Get('plans/:id/runs')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthPlanRunDto)
  getPlanRuns(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Query() query: PlanRunsQueryDto,
  ) {
    return this.healthService.getPlanRuns(farmId, id, query);
  }

  /** RAKHAL-471: protocol rounds — one application of a protocol on one farm day (a real `PlanApplication` for preventive
   * / breeding, derived by plan + day for treatment). Read-only; no `:id` collision (`rounds` is its own segment). */
  @Get('rounds')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthRoundRowDto)
  getRounds(@CurrentFarmId() farmId: string, @Query() query: RoundsQueryDto) {
    return this.roundsService.list(farmId, query);
  }

  /** RAKHAL-472: the cow × step grid of one round, paged by animal, most urgent first. `roundKey` is opaque. */
  @Get('rounds/:roundKey/grid')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthRoundGridDto, { withMeta: true })
  getRoundGrid(
    @CurrentFarmId() farmId: string,
    @Param('roundKey') roundKey: string,
    @Query() query: RoundGridQueryDto,
  ) {
    return this.roundsService.grid(farmId, roundKey, query);
  }

  /** RAKHAL-473: add animals to a round that already exists (up to 100). Animals already on the protocol are skipped. */
  @Post('rounds/:roundKey/animals')
  @RequirePermission('healthcare.update')
  @ApiEnvelopeResponse(HealthRoundAddAnimalsResponseDto, { status: 201 })
  addRoundAnimals(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('roundKey') roundKey: string,
    @Body() dto: AddRoundAnimalsDto,
  ) {
    return this.roundsService.addAnimals(farmId, userId, roundKey, dto);
  }

  /** Record one step for every animal of the round that has it late or due today (200 animals per call). */
  @Post('rounds/:roundKey/record')
  @HttpCode(200)
  @RequirePermission('healthcare.log-treatment')
  @ApiEnvelopeResponse(HealthRoundRecordResponseDto)
  recordRoundStep(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('roundKey') roundKey: string,
    @Body() dto: RecordRoundStepDto,
  ) {
    return this.roundsService.recordStep(farmId, userId, roundKey, dto);
  }

  /** Undo a whole application (every animal of the round) as a mistake: doses reversed, steps deleted. */
  @Post('rounds/:roundKey/cancel')
  @HttpCode(200)
  @RequirePermission('healthcare.update')
  @ApiEnvelopeResponse(HealthRoundCancelResponseDto, { status: 201 })
  cancelRound(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('roundKey') roundKey: string,
    @Body() dto: UndoReasonDto,
  ) {
    return this.roundsService.cancelRound(farmId, userId, roundKey, dto.reason);
  }

  /** Void one recorded dose: stock back to its batches, expense reversed, withdrawal cancelled, step back to pending. */
  @Post('treatments/:id/void')
  @ApiEnvelopeResponse(VoidTreatmentResponseDto)
  @HttpCode(200)
  @RequirePermission('healthcare.update')
  voidTreatment(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: UndoReasonDto,
  ) {
    return this.healthService.voidTreatmentLog(farmId, userId, id, dto.reason);
  }

  @Get('plans/:id/stock-check')
  @ApiEnvelopeResponse(StockCheckResponseDto)
  @RequirePermission('healthcare.read')
  stockCheck(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Query('animals') animals?: string,
  ) {
    return this.healthService.stockCheck(farmId, id, Number(animals) || 1);
  }

  @Patch('plans/:id')
  @RequirePermission('healthcare.update')
  updatePlan(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: UpdateHealthPlanDto,
  ) {
    return this.healthService.updatePlan(farmId, id, dto);
  }

  @Delete('plans/:id')
  @RequirePermission('healthcare.delete')
  @ApiEnvelopeResponse(HealthPlanRowDto)
  deletePlan(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.healthService.deletePlan(farmId, id);
  }

  @Post('plans/:id/apply')
  @RequirePermission('healthcare.update')
  applyPlanToAnimals(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: ApplyPlanToAnimalsDto,
  ) {
    return this.healthService.applyPlanToAnimals(farmId, userId, id, dto);
  }

  @Get('tasks')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(HealthTaskListItemDto)
  getTasks(
    @CurrentFarmId() farmId: string,
    @Query() query: HealthTaskQueryDto,
  ) {
    return this.healthService.getTasks(farmId, query);
  }

  @Get('tasks/calendar')
  @RequirePermission('healthcare.read')
  @ApiEnvelopeResponse(HealthTaskCalendarDayDto, { isArray: true })
  taskCalendar(
    @CurrentFarmId() farmId: string,
    @Query() query: HealthTaskCalendarQueryDto,
  ) {
    return this.healthService.getTaskCalendar(farmId, query);
  }

  @Post('tasks/:id/complete')
  @ApiEnvelopeResponse(HealthTaskResponseDto, { status: 201 })
  @RequirePermission('healthcare.log-treatment')
  completeTask(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.healthService.completeTask(farmId, userId, id);
  }

  /**
   * RD-093: a caseless (`planEnrollmentId`-only) task's only route to a real dose — see
   * `HealthService#logTaskTreatment`'s doc comment. Rejects a task that still has a
   * `healthCaseId` (use `POST /health/cases/:id/log-treatment` for that one instead).
   */
  @Post('tasks/:id/log-treatment')
  @RequirePermission('healthcare.log-treatment')
  @ApiEnvelopeResponse(HealthTaskTreatmentResponseDto, { status: 201 })
  logTaskTreatment(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: LogTaskTreatmentDto,
  ) {
    return this.healthService.logTaskTreatment(farmId, userId, id, dto);
  }

  @Post('tasks/:id/reschedule')
  @ApiEnvelopeResponse(HealthTaskResponseDto, { status: 201 })
  @RequirePermission('healthcare.update')
  rescheduleTask(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: RescheduleHealthTaskDto,
  ) {
    return this.healthService.rescheduleTask(farmId, id, dto);
  }

  @Post('tasks/:id/skip')
  @ApiEnvelopeResponse(HealthTaskResponseDto, { status: 201 })
  @RequirePermission('healthcare.update')
  skipTask(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: SkipHealthTaskDto,
  ) {
    return this.healthService.skipTask(farmId, id, dto);
  }

  @Get('safety-withdrawals')
  @RequirePermission('healthcare.read')
  @ApiPaginatedResponse(SafetyWithdrawalListItemDto)
  getSafetyWithdrawals(
    @CurrentFarmId() farmId: string,
    @Query() query: SafetyWithdrawalQueryDto,
  ) {
    return this.healthService.getSafetyWithdrawals(farmId, query);
  }

  @Post('safety-withdrawals/refresh')
  @ApiEnvelopeResponse(RefreshSafetyWithdrawalsResponseDto, { status: 201 })
  @RequirePermission('healthcare.update')
  refreshSafetyWithdrawals(@CurrentFarmId() farmId: string) {
    return this.healthService.refreshSafetyWithdrawals(farmId);
  }

  /**
   * RAKHAL-276: the only route that can move a withdrawal to `RELEASED` —
   * an explicit, audited action (never a side effect of a read). Same
   * permission as the sibling refresh route above (manager+, not worker).
   */
  @Post('safety-withdrawals/:id/release')
  @ApiEnvelopeResponse(SafetyWithdrawalResponseDto, { status: 201 })
  @RequirePermission('healthcare.update')
  releaseWithdrawal(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @CurrentUserId() userId: string,
  ) {
    return this.healthService.releaseWithdrawal(farmId, id, userId);
  }
}
