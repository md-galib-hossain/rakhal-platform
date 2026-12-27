import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { IdempotencyService } from 'src/common/idempotency/application/idempotency.service';
import {
  ApiIdempotencyKey,
  unwrapIdempotent,
} from 'src/common/idempotency/idempotency.http';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { SubscriptionFeatureGuard } from 'src/modules/subscription/presentation/guards/subscription-feature.guard';
import { RequireFeature } from 'src/modules/subscription/presentation/decorators/require-feature.decorator';
import { FeedConcentrationService } from '../../application/services/feed-concentration.service';
import { FeedRequirementsService } from '../../application/services/feed-requirements.service';
import { RequirementSettingsService } from '../../application/services/requirement-settings.service';
import { FeedDistributionService } from '../../application/services/feed-distribution.service';
import { FeedStockService } from '../../application/services/feed-stock.service';
import { FeedRationResolverService } from '../../application/services/feed-ration-resolver.service';
import { BulkDeleteStockDto } from '../dto/bulk-delete-stock.dto';
import {
  BulkDeleteConcentrationDto,
  CreateConcentrationDto,
  FinalizeConcentrationDto,
  ListConcentrationsPageQueryDto,
  ListConcentrationsQueryDto,
  NormalizeConcentrationDto,
  UpdateConcentrationDto,
} from '../dto/concentration.dto';
import { ListFeedStockQueryDto } from '../dto/list-feed-stock-query.dto';
import { FeedRequirementsQueryDto } from '../dto/feed-requirements-query.dto';
import { UpdateRequirementSettingsDto } from '../dto/update-requirement-settings.dto';
import { LogDistributionDto } from '../dto/log-distribution.dto';
import { PatchRefusalDto } from '../dto/patch-refusal.dto';
import { UpdateStockNutritionDto } from '../dto/update-stock-nutrition.dto';
import { FeedGridCalendarQueryDto } from '../dto/feed-grid-calendar-query.dto';
import {
  FeedEfficiencyQueryDto,
  ListDistributionQueryDto,
} from '../dto/list-distribution-query.dto';
import { FeedGridQueryDto } from '../dto/feed-grid-query.dto';
import { SaveFeedDraftDto } from '../dto/save-feed-draft.dto';
import { ConfirmFeedDraftDto } from '../dto/confirm-feed-draft.dto';
import { FeedCattleHistoryQueryDto } from '../dto/feed-cattle-history-query.dto';
import { FeedIntakeTrendQueryDto } from '../dto/feed-intake-trend-query.dto';
import { VoidFeedCattleItemDto } from '../dto/void-feed-cattle-item.dto';
import { FeedFeedingGridService } from '../../application/services/feed-feeding-grid.service';
import { FeedPlanService } from '../../application/services/feed-plan.service';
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
  FeedCostSummaryDto,
  FeedDistributionListItemDto,
  FeedDistributionResponseDto,
  FeedDmiComparisonDto,
  FeedEfficiencyDto,
  FeedIntakeTrendResponseDto,
  FeedStockDetailResponseDto,
  FeedStockResponseDto,
} from 'src/modules/feed/presentation/dto/feed-response.dto';
import {
  RequirementSettingsResponseDto,
  TodayRequirementResponseDto,
} from 'src/modules/feed/presentation/dto/feed-requirement-response.dto';
import {
  ConcentrationDetailDto,
  ConcentrationFinalizeResponseDto,
  ConcentrationInventoryCheckResponseDto,
  ConcentrationNormalizeResponseDto,
  ConcentrationRemoveResponseDto,
  ConcentrationUsageResponseDto,
  ConcentrationSummaryDto,
  ConcentrationVersionDetailDto,
  ConcentrationVersionDto,
} from 'src/modules/feed/presentation/dto/feed-concentration-response.dto';
import {
  FeedRequirementCattleCalcDto,
  FeedRequirementHerdCalcDto,
  FeedRequirementGroupDto,
  FeedRequirementsBatchDto,
} from 'src/modules/feed/presentation/dto/feed-requirement-calc-response.dto';
import {
  FeedCattleHistoryResponseDto,
  FeedGridCalendarResponseDto,
  FeedGridConfirmResponseDto,
  FeedGridDraftResponseDto,
  FeedGridResponseDto,
  FeedGridVoidResponseDto,
} from 'src/modules/feed/presentation/dto/feed-grid-response.dto';
import {
  FeedCattleProgramResponseDto,
  FeedResolvedRationResponseDto,
} from 'src/modules/feed/presentation/dto/feed-program-response.dto';
import { BulkDeleteResponseDto } from 'src/modules/inventory/presentation/dto/inventory-response.dto';

/**
 * Feed Formulator (PRD §12 / API §8). `/api/v1/feed`. Token tenancy + RBAC +
 * **subscription gate**: Feed Formulator is a Starter/Pro feature
 * (`feed.formulator`, RAKHAL-219); baseline guard makes it read-only in grace.
 */
@ApiTags('Feed')
@ApiBearerAuth()
@Controller('feed')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
  SubscriptionFeatureGuard,
)
@RequireFeature('feed.formulator')
export class FeedController {
  constructor(
    private readonly requirements: FeedRequirementsService,
    private readonly requirementSettings: RequirementSettingsService,
    private readonly concentrations: FeedConcentrationService,
    private readonly idempotency: IdempotencyService,
    private readonly distributions: FeedDistributionService,
    private readonly stock: FeedStockService,
    private readonly rationResolver: FeedRationResolverService,
    private readonly feedingGrid: FeedFeedingGridService,
    private readonly plans: FeedPlanService,
  ) {}

  // ---- Requirements -------------------------------------------------------
  @Get('requirements')
  @RequirePermission('feed.read')
  @ApiExtraModels(
    FeedRequirementCattleCalcDto,
    FeedRequirementHerdCalcDto,
    FeedRequirementsBatchDto,
    FeedRequirementGroupDto,
  )
  @ApiResponse({
    status: 200,
    description:
      'The shape depends on the query: `?cattleIds=a,b,c` returns the batched per-cow result, `?cattleId=` one cow (calculated or manual), neither a herd-level calculation from the typed inputs.',
    schema: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean', enum: [true] },
        data: {
          oneOf: [
            { $ref: getSchemaPath(FeedRequirementsBatchDto) },
            { $ref: getSchemaPath(FeedRequirementGroupDto) },
            { $ref: getSchemaPath(FeedRequirementCattleCalcDto) },
            { $ref: getSchemaPath(FeedRequirementHerdCalcDto) },
          ],
        },
      },
    },
  })
  getRequirements(
    @CurrentFarmId() farmId: string,
    @Query() query: FeedRequirementsQueryDto,
  ) {
    // RAKHAL-454: `?cattleIds=a,b,c` is the batched per-cow mode (requirement + data-quality flags).
    if (query.cattleIds?.length)
      return this.requirements.forCattle(farmId, query.cattleIds, query.date);
    // W1: `?animalGroupId=` is the mean requirement of a group's current members.
    if (query.animalGroupId)
      return this.requirements.forGroup(farmId, query.animalGroupId);
    return this.requirements.calc(farmId, query);
  }

  /** Farm-wide "Today's Feed Requirement" rollup (2026-08-13, user request). */
  @Get('today-requirement')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(TodayRequirementResponseDto)
  todaysRequirement(@CurrentFarmId() farmId: string) {
    return this.requirements.getTodaysRequirement(farmId);
  }

  // ---- Requirement settings (RAKHAL-409, PRD §12.13) ----------------------
  /**
   * The tuning numbers behind every requirement calculation: the effective values, the
   * layers that produced them (farm changes -> active preset -> built-in defaults), and
   * the field metadata an editor needs to render them.
   */
  @Get('requirement-settings')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(RequirementSettingsResponseDto)
  getRequirementSettings(@CurrentFarmId() farmId: string) {
    return this.requirementSettings.describe(farmId);
  }

  /**
   * Change this farm's requirement model. Sparse — only the supplied fields are stored.
   * Applies to future calculations only; nothing already saved is recomputed.
   */
  @Put('requirement-settings')
  @RequirePermission('feed.update')
  @ApiEnvelopeResponse(RequirementSettingsResponseDto)
  updateRequirementSettings(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: UpdateRequirementSettingsDto,
  ) {
    return this.requirementSettings.saveFarmChanges(
      farmId,
      userId,
      dto.changes,
      dto.notes,
    );
  }

  /** Drop this farm's changes and go back to the standard model. */
  @Delete('requirement-settings')
  @RequirePermission('feed.update')
  @ApiEnvelopeResponse(RequirementSettingsResponseDto)
  resetRequirementSettings(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.requirementSettings.resetFarmChanges(farmId, userId);
  }

  // ---- Concentration templates -------------------------------------------
  @Get('concentrations')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(ConcentrationSummaryDto, { isArray: true })
  listConcentrations(
    @CurrentFarmId() farmId: string,
    @Query() query: ListConcentrationsQueryDto,
  ) {
    return this.concentrations.list(farmId, query.kind, query.includeArchived);
  }

  /** Cursor-paged, searchable version of the list above (`search`, `kind`, `limit`, `cursor`). Declared before
   * `concentrations/:id` so `page` is never read as an id. */
  @Get('concentrations/page')
  @RequirePermission('feed.read')
  @ApiPaginatedResponse(ConcentrationSummaryDto)
  listConcentrationsPage(
    @CurrentFarmId() farmId: string,
    @Query() query: ListConcentrationsPageQueryDto,
  ) {
    return this.concentrations.listPage(farmId, query);
  }

  @Post('concentrations')
  @RequirePermission('feed.create')
  @ApiEnvelopeResponse(ConcentrationDetailDto, { status: 201 })
  createConcentration(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: CreateConcentrationDto,
  ) {
    return this.concentrations.create(farmId, userId, dto);
  }

  @Post('concentrations/normalize')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(ConcentrationNormalizeResponseDto, { status: 201 })
  normalize(
    @CurrentFarmId() farmId: string,
    @Body() dto: NormalizeConcentrationDto,
  ) {
    return this.concentrations.normalize(farmId, dto);
  }

  /** Multi-select delete (user request 2026-07-18) — registered before the `:id` routes so Nest
   * doesn't try to match "bulk-delete" as an id (no conflict here since this is POST and the `:id`
   * routes are GET/PATCH/DELETE, but keeping the static route grouped above them for clarity). */
  @Post('concentrations/bulk-delete')
  @RequirePermission('feed.delete')
  @ApiEnvelopeResponse(BulkDeleteResponseDto, { status: 201 })
  bulkDeleteConcentrations(
    @CurrentFarmId() farmId: string,
    @Body() dto: BulkDeleteConcentrationDto,
  ) {
    return this.concentrations.removeMany(farmId, dto.ids);
  }

  @Get('concentrations/:id')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(ConcentrationDetailDto)
  getConcentration(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.concentrations.get(farmId, id);
  }

  /** Active plans and live recipes that use this recipe: shown before it is archived. */
  @Get('concentrations/:id/usage')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(ConcentrationUsageResponseDto)
  concentrationUsage(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.concentrations.usage(farmId, id);
  }

  @Patch('concentrations/:id')
  @RequirePermission('feed.update')
  @ApiEnvelopeResponse(ConcentrationDetailDto)
  updateConcentration(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateConcentrationDto,
  ) {
    return this.concentrations.update(farmId, id, dto, userId);
  }

  @Delete('concentrations/:id')
  @RequirePermission('feed.delete')
  @ApiEnvelopeResponse(ConcentrationRemoveResponseDto)
  removeConcentration(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
  ) {
    return this.concentrations.remove(farmId, id);
  }

  /** Explicit-checkpoint versioning, `FEED_MIXTURE` only (2026-08-13, user request). */
  @Post('concentrations/:id/save-version')
  @RequirePermission('feed.update')
  @ApiEnvelopeResponse(ConcentrationVersionDto, { status: 201 })
  saveVersion(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body('name') name?: string,
  ) {
    return this.concentrations.saveAsVersion(farmId, userId, id, name);
  }

  @Get('concentrations/:id/versions')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(ConcentrationVersionDetailDto, { isArray: true })
  listVersions(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.concentrations.listVersions(farmId, id);
  }

  /** Promote this concentration into a reusable zero-stock inventory `FeedItem` kept in sync with the
   * recipe ("concentrates become reusable feed items") — see `FeedConcentrationService.finalize`. */
  @Post('concentrations/:id/finalize')
  @RequirePermission('feed.update')
  @ApiEnvelopeResponse(ConcentrationFinalizeResponseDto, { status: 201 })
  @ApiIdempotencyKey()
  async finalizeConcentration(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() dto: FinalizeConcentrationDto,
  ) {
    // Every finalize deducts stock and creates a batch, so a double tap or a retry after a timeout used to feed
    // twice. With an Idempotency-Key a repeat returns the first answer instead (ADR-006); without one it behaves as before.
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: `feed.finalizeConcentration:${id}`,
        key: idempotencyKey,
        body: dto,
      },
      () =>
        this.concentrations.finalize(farmId, userId, id, dto.batchQuantityKg),
    );
    return unwrapIdempotent(res, outcome);
  }

  /** Which lines of this recipe are backed by inventory the farm owns, and which must be added
   * first — the same check `finalize` enforces (finalize needs no wallet: the feed is already
   * bought). Drives the Feed Formulator finalize sheet. */
  @Get('concentrations/:id/inventory-check')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(ConcentrationInventoryCheckResponseDto)
  concentrationInventoryCheck(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
  ) {
    return this.concentrations.inventoryCheck(farmId, id);
  }

  // ---- Layered ration resolution (herd -> group -> individual) ------------
  /** Which active `FEED_MIXTURE` ration this cow is actually on right now, most-specific-wins
   * (2026-08-13, user request). Used by the Cattle feeding tab and DMI comparison. */
  @Get('cattle/:cattleId/resolved-ration')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedResolvedRationResponseDto)
  async resolvedRation(
    @CurrentFarmId() farmId: string,
    @Param('cattleId') cattleId: string,
  ) {
    const resolved = await this.rationResolver.resolveActiveRation(
      farmId,
      cattleId,
    );
    if (!resolved) return { match_level: null, concentration: null };
    return {
      match_level: resolved.matchLevel,
      concentration: await this.concentrations.get(
        farmId,
        resolved.concentration.id,
      ),
    };
  }

  /** The feeding program this cow is on right now (RAKHAL-458): plan, how it reaches her (individual /
   * group / herd), each line's resolved source + density + stock, and any group overlap. `{ program: null }`
   * when none is applied. */
  @Get('cattle/:cattleId/program')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedCattleProgramResponseDto)
  programForCattle(
    @CurrentFarmId() farmId: string,
    @Param('cattleId') cattleId: string,
  ) {
    return this.plans.programForCattle(farmId, cattleId);
  }

  /** Actual vs expected dry-matter intake for a cow (2026-08-13, user request). */
  @Get('cattle/:cattleId/dmi')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedDmiComparisonDto)
  dmiComparison(
    @CurrentFarmId() farmId: string,
    @Param('cattleId') cattleId: string,
    @Query('date') date?: string,
  ) {
    return this.distributions.getDmiComparison(farmId, cattleId, date);
  }

  /** Daily dry-matter & as-fed intake trend for a cow over the trailing N days. */
  @Get('cattle/:cattleId/intake-trend')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedIntakeTrendResponseDto)
  intakeTrend(
    @CurrentFarmId() farmId: string,
    @Param('cattleId') cattleId: string,
    @Query() query: FeedIntakeTrendQueryDto,
  ) {
    return this.distributions.getIntakeTrend(farmId, cattleId, query.days);
  }

  // ---- Feed distribution (§12.5) -----------------------------------------
  @Get('distributions')
  @RequirePermission('feed.read')
  @ApiPaginatedResponse(FeedDistributionListItemDto)
  listDistributions(
    @CurrentFarmId() farmId: string,
    @Query() query: ListDistributionQueryDto,
  ) {
    return this.distributions.list(farmId, query);
  }

  @Post('distributions')
  @RequirePermission('feed.distribution-log')
  @ApiEnvelopeResponse(FeedDistributionResponseDto, { status: 201 })
  @ApiIdempotencyKey()
  async logDistribution(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: LogDistributionDto,
  ) {
    // Feed Today deducts stock on every call; with an Idempotency-Key a double tap or a retry returns the first
    // answer instead of logging (and deducting) twice. Without a key it behaves as before.
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'feed.logDistribution',
        key: idempotencyKey,
        body: dto,
      },
      () => this.distributions.create(farmId, userId, dto),
    );
    return unwrapIdempotent(res, outcome);
  }

  // ---- Feeding Grid (2026-08-15, replaces Quick Feed) ---------------------
  /** One day's per-cow feeding grid — existing drafts for that day + each cow's carried-forward
   * default (most recent confirmed per-head quantity). */
  @Get('grid')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedGridResponseDto)
  getFeedingGrid(
    @CurrentFarmId() farmId: string,
    @Query() query: FeedGridQueryDto,
  ) {
    return this.feedingGrid.getGrid(farmId, query.date);
  }

  /** RAKHAL-434: per-day feeding-entry status for the missed-entry calendar picker. */
  @Get('grid/calendar')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedGridCalendarResponseDto)
  getFeedingGridCalendar(
    @CurrentFarmId() farmId: string,
    @Query() query: FeedGridCalendarQueryDto,
  ) {
    return this.feedingGrid.calendar(farmId, query.month);
  }

  /** Auto-save a day's per-cow grid quantities for one feed source. No inventory effect. */
  @Post('grid/draft')
  @RequirePermission('feed.distribution-log')
  @ApiEnvelopeResponse(FeedGridDraftResponseDto, { status: 201 })
  saveFeedDraft(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: SaveFeedDraftDto,
  ) {
    return this.feedingGrid.saveDraft(farmId, userId, dto);
  }

  /** Turn a day's feeding-grid quantities into one real `FeedDistribution` + inventory decrement. */
  @Post('grid/confirm')
  @RequirePermission('feed.distribution-log')
  @ApiEnvelopeResponse(FeedGridConfirmResponseDto, { status: 201 })
  confirmFeedDraft(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: ConfirmFeedDraftDto,
  ) {
    return this.feedingGrid.confirm(farmId, userId, dto);
  }

  /** RAKHAL-441 — one cow's own feeding entries for one exact day (defaults to today). */
  @Get('grid/cattle/:cattleId/history')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedCattleHistoryResponseDto)
  getCattleHistory(
    @CurrentFarmId() farmId: string,
    @Param('cattleId') cattleId: string,
    @Query() query: FeedCattleHistoryQueryDto,
  ) {
    return this.feedingGrid.cattleHistory(farmId, cattleId, query.date);
  }

  /** RAKHAL-441 §5 — void exactly one cow's line from a confirmed Feeding Grid distribution. */
  @Post('grid/distributions/:distributionId/cattle/:cattleItemId/void')
  @RequirePermission('feed.delete')
  @ApiEnvelopeResponse(FeedGridVoidResponseDto, { status: 201 })
  voidCattleItem(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('distributionId') distributionId: string,
    @Param('cattleItemId') cattleItemId: string,
    @Body() dto: VoidFeedCattleItemDto,
  ) {
    return this.feedingGrid.voidCattleItem(
      farmId,
      userId,
      distributionId,
      cattleItemId,
      dto,
    );
  }

  /** Farm-wide feed cost/cow/day + cost/litre + trend (2026-08-13, user request — Dashboard +
   * Reports need this, not just the per-lactation view Reproduction already has). */
  @Get('cost-summary')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedCostSummaryDto)
  costSummary(@CurrentFarmId() farmId: string, @Query('days') days?: string) {
    return this.distributions.getFarmFeedCostSummary(
      farmId,
      days ? Number(days) : undefined,
    );
  }

  @Get('efficiency')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedEfficiencyDto)
  efficiency(
    @CurrentFarmId() farmId: string,
    @Query() query: FeedEfficiencyQueryDto,
  ) {
    return this.distributions.efficiency(farmId, query);
  }

  @Get('distributions/:id')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedDistributionResponseDto)
  getDistribution(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.distributions.get(farmId, id);
  }

  /** Next-day leftover weigh-in (2026-08-13, user request). */
  @Patch('distributions/:id/refusal')
  @RequirePermission('feed.distribution-log')
  @ApiEnvelopeResponse(FeedDistributionResponseDto)
  patchRefusal(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: PatchRefusalDto,
  ) {
    return this.distributions.patchRefusal(farmId, id, dto);
  }

  // ---- Feed stock (§12.5 follow-up — TMR ↔ Inventory linkage) -------------
  @Get('stock')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedStockResponseDto, { isArray: true })
  listStock(
    @CurrentFarmId() farmId: string,
    @Query() query: ListFeedStockQueryDto,
  ) {
    return this.stock.list(farmId, query.includeArchived);
  }

  /** Multi-select delete (bulk-action dock, 2026-07-21) — registered before `stock/:id` so Nest
   * doesn't try to match "bulk-delete" as an id (no real conflict here since this is POST and the
   * `:id` routes are GET/DELETE, but keeping it grouped for clarity/precedent). */
  @Post('stock/bulk-delete')
  @RequirePermission('feed.delete')
  @ApiEnvelopeResponse(BulkDeleteResponseDto, { status: 201 })
  bulkDeleteStock(
    @CurrentFarmId() farmId: string,
    @Body() dto: BulkDeleteStockDto,
  ) {
    return this.stock.removeMany(farmId, dto.ids);
  }

  @Get('stock/:id')
  @RequirePermission('feed.read')
  @ApiEnvelopeResponse(FeedStockDetailResponseDto)
  getStock(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.stock.get(farmId, id);
  }

  /** Delete a stock lot from inventory (user request 2026-07-19 — "form inventory it can be also
   * deleted"). Soft-delete, same as `removeConcentration` above. */
  @Delete('stock/:id')
  @RequirePermission('feed.delete')
  @ApiEnvelopeResponse(FeedStockResponseDto)
  archiveStock(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.stock.archive(farmId, id);
  }

  /** RAKHAL-327: correct a produced batch's nutrient snapshot once real data comes back (e.g. a
   * lab report) — the recipe's on-paper values at finalize time are only a starting estimate. */
  @Patch('stock/:id/nutrition')
  @RequirePermission('feed.update')
  @ApiEnvelopeResponse(FeedStockResponseDto)
  updateStockNutrition(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateStockNutritionDto,
  ) {
    return this.stock.updateNutrition(farmId, userId, id, dto);
  }
}
