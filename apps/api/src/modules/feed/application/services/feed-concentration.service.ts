import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FeedConcentration,
  FeedConcentrationItem,
  FeedConcentrationKind,
  FeedItem,
  NutritionProfile,
  Prisma,
} from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { getCursorArgs, toCursorPage } from 'src/common/pagination';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import { EffectiveFeed } from '../../domain/effective-feed';
import {
  diffNutrition,
  NutritionValues,
  toNutritionValues,
} from '../../domain/nutrition-profile';
import { NutritionProfileService } from './nutrition-profile.service';
import {
  balanceScore,
  computeTotals,
  FormulaLine,
  FormulaTotals,
  normalize,
} from '../../domain/formula-math';
import { computeRequirements, Requirements } from '../../domain/requirements';
import { RequirementSettingsService } from './requirement-settings.service';
import {
  CreateConcentrationDto,
  ListConcentrationsPageQueryDto,
  NormalizeConcentrationDto,
  UpdateConcentrationDto,
} from '../../presentation/dto/concentration.dto';
import { FeedStockService, StockNutritionSnapshot } from './feed-stock.service';
import {
  FeedRequirementsService,
  type GroupTarget,
} from './feed-requirements.service';
import { FeedLotResolver } from './feed-lot-resolver.service';
import { FeedDistributionService } from './feed-distribution.service';
import {
  FeedDrawPlan,
  FeedItemService,
} from 'src/modules/inventory/application/services/feed-item.service';
import { resolveKgPerUnit } from 'src/modules/inventory/application/services/unit.service';
import { lineKey, RecipeLineRef } from '../../domain/recipe-line';

type ConcentrationWithItems = FeedConcentration & {
  items: FeedConcentrationItem[];
};

const round2 = (v: number) => Math.round(v * 100) / 100;

/** A saved or draft recipe line, however it arrived (Prisma row or request DTO). */
type LineLike = {
  feedItemId?: string | null;
  feedItemBatchId?: string | null;
  feedStockId?: string | null;
  amountKg: number;
};
const lineRef = (i: LineLike): RecipeLineRef => ({
  feedItemId: i.feedItemId ?? null,
  feedItemBatchId: i.feedItemBatchId ?? null,
  feedStockId: i.feedStockId ?? null,
});

/**
 * Concentration templates (PRD §12.3–12.4, RAKHAL-082): the formula builder.
 * Persists name + target + recipe lines (inventory items / prepared batches); on read, enriches with nutritional
 * totals, a 0–100 balance score vs the target's requirements, and cost — all via
 * the pure `formula-math`/`requirements` domain. `normalize` scales a draft to
 * meet the dry-matter target. Farm-scoped throughout.
 */
@Injectable()
export class FeedConcentrationService {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: LoggerService,
    private readonly feedStock: FeedStockService,
    private readonly feedRequirements: FeedRequirementsService,
    private readonly requirementSettings: RequirementSettingsService,
    private readonly feedDistribution: FeedDistributionService,
    private readonly lotResolver: FeedLotResolver,
    private readonly feedItems: FeedItemService,
    private readonly profiles: NutritionProfileService,
  ) {
    this.log = this.logger.setContext(FeedConcentrationService.name);
  }

  async list(
    farmId: string,
    kind?: FeedConcentrationKind,
    includeArchived = false,
  ) {
    const rows = await this.prisma.feedConcentration.findMany({
      where: {
        farmId,
        ...(includeArchived ? {} : { deletedAt: null }),
        ...(kind ? { kind } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
    return this.enrichRows(farmId, rows);
  }

  /**
   * `GET /feed/concentrations/page`: the same rows and shape as {@link list}, cursor-paged and searchable by name.
   * The plain list returns every recipe of the farm in one response (3,495 on the shared dev farm) and prices and
   * resolves the requirement of all of them; a phone needs a page of 20 and a search box.
   */
  async listPage(farmId: string, query: ListConcentrationsPageQueryDto) {
    const rows = await this.prisma.feedConcentration.findMany({
      where: {
        farmId,
        ...(query.includeArchived ? {} : { deletedAt: null }),
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.search
          ? { name: { contains: query.search, mode: 'insensitive' as const } }
          : {}),
      },
      orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
      include: { items: true },
      ...getCursorArgs(query),
    });
    const page = toCursorPage(rows, query);
    return {
      items: await this.enrichRows(farmId, page.items),
      meta: page.meta,
    };
  }

  /** Enrich a set of rows the way the list does: one batched requirement resolve and one batched line pricing. */
  private async enrichRows(farmId: string, rows: ConcentrationWithItems[]) {
    const finalizedIds = await this.finalizedIds(
      farmId,
      rows.map((r) => ({ id: r.id, kind: r.kind })),
    );
    // One batched resolve for the whole page (RAKHAL-411) — resolving per row would be an
    // O(N) round-trip to cattle/reproduction/milk for a list that is usually a handful of rows
    // but need not stay that way.
    // RD-079: price every line on the page in one pass too. `enrich()` used to call
    // `effectiveMap()` itself, which is two queries, so listing N rations cost 2N round-trips
    // just to resolve prices — measured at 2691 for ~1345 rations, growing by exactly 2 per
    // ration added. The map is keyed by feed item id, so one shared map serves every row.
    // W1: every GROUP recipe on the page resolves its group in one batch (members + their requirements).
    const groupTargets = await this.feedRequirements.groupTargets(
      farmId,
      rows.flatMap((r) =>
        r.targetType === 'GROUP' && r.animalGroupId ? [r.animalGroupId] : [],
      ),
    );
    const [requirements, effById] = await Promise.all([
      this.feedRequirements.resolveForConcentrations(
        farmId,
        rows,
        groupTargets,
      ),
      this.effectiveLineMap(
        farmId,
        rows.flatMap((r) => r.items),
      ),
    ]);
    return Promise.all(
      rows.map((r) =>
        this.enrich(
          farmId,
          r,
          false,
          finalizedIds,
          requirements.get(r.id) ?? null,
          effById,
          r.animalGroupId ? (groupTargets.get(r.animalGroupId) ?? null) : null,
        ),
      ),
    );
  }

  async get(farmId: string, id: string) {
    const row = await this.getOrThrow(farmId, id);
    const finalizedIds = await this.finalizedIds(farmId, [
      { id: row.id, kind: row.kind },
    ]);
    return this.enrich(farmId, row, true, finalizedIds);
  }

  /** Which of these concentration ids have ever been finalized at least once. The two kinds
   * finalize into different things — a Concentrate Mixer is a virtual recipe/calculator that
   * never consumes inventory, only ever promotes/refreshes its zero-stock inventory `FeedItem`; a Total
   * Mixed Ration is the real ration, and finalizing one produces an actual `FeedStock` inventory
   * lot (see `finalize()`'s doc comment) — so each kind needs its own existence check, never the
   * other's. */
  private async finalizedIds(
    farmId: string,
    rows: { id: string; kind: FeedConcentrationKind }[],
  ): Promise<Set<string>> {
    const templateIds = rows
      .filter((r) => r.kind === 'CONCENTRATE_TEMPLATE')
      .map((r) => r.id);
    const mixtureIds = rows
      .filter((r) => r.kind === 'FEED_MIXTURE')
      .map((r) => r.id);
    // `in: []` is a safe no-op query (returns `[]`), so both queries can always run — no need to
    // branch on whether either id list is non-empty, which sidesteps a TS inference gotcha where a
    // ternary's two `Promise.all` branches (a real query vs `Promise.resolve([])`) collapse to `any`.
    // No `deletedAt` filter on either read (RAKHAL-310): this only asks
    // "has this concentration ever been finalized", which must stay true
    // even if the resulting item/stock row was later archived.
    const [itemRows, stockRows] = await Promise.all([
      this.prisma.feedItem.findMany({
        where: { farmId, sourceConcentrationId: { in: templateIds } },
        select: { sourceConcentrationId: true },
      }),
      this.prisma.feedStock.findMany({
        where: { farmId, sourceConcentrationId: { in: mixtureIds } },
        select: { sourceConcentrationId: true },
        distinct: ['sourceConcentrationId'],
      }),
    ]);
    return new Set([
      ...itemRows.map((r) => r.sourceConcentrationId as string),
      ...stockRows.map((r) => r.sourceConcentrationId),
    ]);
  }

  async create(farmId: string, userId: string, dto: CreateConcentrationDto) {
    // Concentrate Mixer templates are recipes, not cow-targeted rations — force-null every target
    // field regardless of what the payload sent (belt-and-suspenders: the frontend form also never
    // shows these fields for this kind, but a template must never accidentally end up bucketed as a
    // Feed Mixture the way every concentration did before `kind` existed, user request 2026-07-18).
    const isTemplate = dto.kind === 'CONCENTRATE_TEMPLATE';
    const targetType = isTemplate ? undefined : dto.targetType;
    const isGroup = !isTemplate && targetType === 'GROUP';
    // W1: a GROUP recipe carries the group, never a cow.
    const cattleId = isTemplate || isGroup ? undefined : dto.cattleId;
    const animalGroupId = isGroup ? dto.animalGroupId : undefined;
    let targetWeightKg = isTemplate ? undefined : dto.targetWeightKg;
    let targetMilkL = isTemplate ? undefined : dto.targetMilkL;

    // Once a real cow target is picked, manual weight/milk entry is optional (user request
    // 2026-07-18) — the wizard already surfaces these live-derived values, so the backend must be
    // able to resolve them too instead of hard-rejecting whenever they're omitted. Reuses the exact
    // same cattle derivation `GET /feed/requirements` already exposes to the wizard's live
    // preview, so the stored value matches what the farmer actually saw on screen.
    if (isGroup) {
      await this.validateGroupTarget(farmId, animalGroupId);
    }
    if (
      !isTemplate &&
      !isGroup &&
      (targetWeightKg == null || targetMilkL == null)
    ) {
      if (cattleId) {
        const resolved = await this.feedRequirements.calc(farmId, {
          cattleId,
          weightKg: targetWeightKg,
          milkTargetL: targetMilkL,
        });
        targetWeightKg ??= resolved.inputs.weight_kg;
        targetMilkL ??= resolved.inputs.milk_target_l;
      }
      if (targetWeightKg == null || targetMilkL == null) {
        throw new BadRequestException(
          'A Total Mixed Ration requires targetWeightKg and targetMilkL — supply them manually or target a cow with a real weight record',
        );
      }
    }

    await this.validateTargets(farmId, cattleId);
    this.assertLineIdentity(dto.items);
    await this.assertBatchLinks(farmId, dto.items);
    if (!isTemplate) {
      await this.assertHasConcentrateDerivedLine(farmId, dto.items);
    }

    const created = await this.prisma.feedConcentration.create({
      data: {
        farmId,
        kind: dto.kind,
        name: dto.name,
        durationDays: dto.durationDays,
        targetType,
        cattleId,
        animalGroupId,
        targetWeightKg,
        targetMilkL,
        createdBy: userId,
        items: {
          create: dto.items.map((i) => ({
            amountKg: i.amountKg,
            feedItemId: i.feedItemId,
            feedItemBatchId: i.feedItemBatchId,
            feedStockId: i.feedStockId,
          })),
        },
      },
      include: { items: true },
    });
    this.log.info('Feed concentration created', {
      farmId,
      id: created.id,
      kind: created.kind,
    });
    return this.enrich(farmId, created, true);
  }

  /**
   * `kind` is immutable — a template can never pick up a target via edit either (same
   * defense-in-depth as `create`, see that method's comment). Live-sync (user request
   * 2026-07-18): if this template has already been finalized at least once, every save keeps its
   * promoted `FeedItem` in sync — no extra Finalize click needed for the change to reach
   * every TMR that already uses it. Never auto-promotes an item that doesn't exist yet
   * (see `refreshPromotedItemIfExists`'s doc comment) — that stays a deliberate Finalize
   * action.
   */
  async update(
    farmId: string,
    id: string,
    dto: UpdateConcentrationDto,
    userId?: string,
  ) {
    const existing = await this.getOrThrow(farmId, id);
    const isTemplate = existing.kind === 'CONCENTRATE_TEMPLATE';
    const targetType = isTemplate ? undefined : dto.targetType;
    const targetWeightKg = isTemplate ? undefined : dto.targetWeightKg;
    const targetMilkL = isTemplate ? undefined : dto.targetMilkL;
    // W1: switching to GROUP sets the group and clears the cow; switching to anything else clears the group (the DB
    // CHECK `FeedConcentration_group_matches_type` would reject a stale one). Re-sending only `animalGroupId` on a
    // GROUP recipe changes its group.
    const switchingToGroup = !isTemplate && targetType === 'GROUP';
    const staysGroup =
      !isTemplate &&
      targetType === undefined &&
      existing.targetType === 'GROUP' &&
      dto.animalGroupId !== undefined;
    const cattleId =
      isTemplate || switchingToGroup || staysGroup ? undefined : dto.cattleId;
    const clearCattle = switchingToGroup;
    const animalGroupId =
      switchingToGroup || staysGroup
        ? dto.animalGroupId
        : !isTemplate && targetType !== undefined
          ? null
          : undefined;
    if (switchingToGroup || staysGroup) {
      await this.validateGroupTarget(farmId, dto.animalGroupId);
    }

    await this.validateTargets(farmId, cattleId);
    if (dto.items) {
      this.assertLineIdentity(dto.items);
      await this.assertBatchLinks(farmId, dto.items);
      if (!isTemplate) {
        await this.assertHasConcentrateDerivedLine(farmId, dto.items);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.items) {
        await tx.feedConcentrationItem.deleteMany({
          where: { concentrationId: id },
        });
        await tx.feedConcentrationItem.createMany({
          data: dto.items.map((i) => ({
            concentrationId: id,
            amountKg: i.amountKg,
            feedItemId: i.feedItemId,
            feedItemBatchId: i.feedItemBatchId,
            feedStockId: i.feedStockId,
          })),
        });
      }
      return tx.feedConcentration.update({
        where: { id },
        data: {
          name: dto.name,
          durationDays: dto.durationDays,
          targetType,
          cattleId: clearCattle ? null : cattleId,
          animalGroupId,
          targetWeightKg,
          targetMilkL,
        },
        include: { items: true },
      });
    });

    if (isTemplate) {
      await this.refreshPromotedItemIfExists(farmId, userId, updated);
    }

    this.log.info('Feed concentration updated', { farmId, id });
    return this.enrich(farmId, updated, true);
  }

  /**
   * Where a recipe is still used: active feed plans (naming it directly, or through the inventory item a
   * finalized Concentrate Mixer is published as) and other live recipes built on that item. Read-only: the app
   * shows it before archiving, because `remove()` does not refuse a recipe that is in use.
   */
  async usage(farmId: string, id: string) {
    await this.getOrThrow(farmId, id);
    const promoted = await this.prisma.feedItem.findMany({
      where: { farmId, sourceConcentrationId: id, deletedAt: null },
      select: { id: true },
    });
    const promotedIds = promoted.map((i) => i.id);
    const [plans, recipes] = await Promise.all([
      this.prisma.feedPlan.findMany({
        where: {
          farmId,
          isActive: true,
          lines: {
            some: {
              OR: [
                { concentrationId: id },
                { feedItemId: { in: promotedIds } },
              ],
            },
          },
        },
        select: {
          id: true,
          name: true,
          assignments: {
            where: { removedAt: null },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: { name: 'asc' },
      }),
      promotedIds.length
        ? this.prisma.feedConcentration.findMany({
            where: {
              farmId,
              deletedAt: null,
              id: { not: id },
              items: { some: { feedItemId: { in: promotedIds } } },
            },
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
          })
        : ([] as { id: string; name: string }[]),
    ]);
    return {
      plans: plans.map((p) => ({
        id: p.id,
        name: p.name,
        applied: p.assignments.length > 0,
      })),
      recipes: recipes.map((r) => ({ id: r.id, name: r.name })),
    };
  }

  /** Archiving a concentration must also archive the `FeedItem` promoted from it
   * (`finalize()`'s `sourceConcentrationId`) — otherwise the ghost item stays selectable in every
   * picker forever, even though the user believes they deleted it (user report 2026-07-18). */
  async remove(farmId: string, id: string) {
    await this.getOrThrow(farmId, id);
    await this.prisma.$transaction([
      this.prisma.feedConcentration.update({
        where: { id },
        data: { deletedAt: new Date() },
      }),
      this.prisma.feedItem.updateMany({
        where: { farmId, sourceConcentrationId: id, deletedAt: null },
        data: { deletedAt: new Date() },
      }),
    ]);
    this.log.info('Feed concentration archived', { farmId, id });
    return { id, archived: true };
  }

  /** Multi-select delete (user request 2026-07-18) — one `updateMany`, silently skipping any id
   * outside this farm or already inactive rather than erroring the whole batch. Also archives any
   * `FeedItem` promoted from these concentrations — see `remove()`'s doc comment. */
  async removeMany(farmId: string, ids: string[]) {
    const [result] = await this.prisma.$transaction([
      this.prisma.feedConcentration.updateMany({
        where: { farmId, id: { in: ids }, deletedAt: null },
        data: { deletedAt: new Date() },
      }),
      this.prisma.feedItem.updateMany({
        where: { farmId, sourceConcentrationId: { in: ids }, deletedAt: null },
        data: { deletedAt: new Date() },
      }),
    ]);
    this.log.info('Feed concentrations bulk-archived', {
      farmId,
      requested: ids.length,
      archived: result.count,
    });
    return { deleted: result.count };
  }

  /**
   * **Concentrate Mixer** (`kind=CONCENTRATE_TEMPLATE`) is a formula builder — a farm can create
   * unlimited templates. Finalizing one promote-or-refreshes the formula into a reusable
   * zero-stock inventory `FeedItem`, an **upsert by `sourceConcentrationId`**, not "always create a new
   * frozen version" (editing the template live-propagates to every TMR already using it: the TMR line
   * resolves nutrition from that item's current profile — see `effectiveLineMap()` — so updating this
   * one item in place is all propagation needs). RAKHAL-421 (2026-09-13, closes RD-080): finalizing a
   * Concentrate Mixer now **also** produces a `FeedStock` batch/lot (`kind: CONCENTRATE_TEMPLATE`)
   * via `FeedStockService.produceFromConcentration` — RAKHAL-406 (2026-08-28) had this produce a
   * plain Inventory `FeedItem` instead, which put two incompatible "prepared feed" shapes in the
   * database (RD-080); this unifies both kinds onto `FeedStock`, so a concentrate batch gets the
   * same `FeedStockMovement` audit trail, frozen nutrient snapshot and soft-delete a TMR batch
   * always had, and needs no "kg unit exists in the catalog" precondition (`FeedStock` is
   * kg-native). `producedQtyKg`/`currentStockKg` set from `batchQuantityKg` (defaults to the
   * formula's own `totalAsFedKg` when omitted) — every finalize call creates a **new** `FeedStock`
   * row (not an upsert, unlike the item promotion above), since each finalize represents a
   * distinct physical batch the farmer mixed. `producedCostTk` is always the recipe's full
   * `total_cost_tk`, regardless of `batchQuantityKg` — that parameter scales how much of the batch
   * was produced, not the recipe's cost.
   * **Total Mixed Ration** (`kind=FEED_MIXTURE`) is the real ration actually fed to cows —
   * finalizing one produces a `FeedStock` lot the same way, but with no item promotion
   * (user request 2026-07-18: a TMR is the final ration, never a building block for another
   * recipe). Producing a new physical stock batch on every finalize stays a **deliberate,
   * unconditional action** for both kinds (not idempotent — refinalizing produces another lot);
   * only the item-promotion half (Concentrate Mixer only) stays idempotent. A plain
   * edit-save (`update()`) can refresh nutrition on either kind, but never produces stock.
   * RAKHAL-428 (2026-09-15, closes RD-090): payment is symmetric across both kinds too — a
   * finalize with real unlinked cost (lines not backed by an owned batch) requires
   * `financialAccountId` and posts an Inventory-debit/cash-credit journal for the unlinked
   * portion, whether the batch produced is a Concentrate Mixer's or a TMR's. Before this, only
   * `FEED_MIXTURE` paid — a Concentrate Mixer could produce a real, sellable `FeedStock` batch
   * from feed it never paid for.
   */
  async finalize(
    farmId: string,
    userId: string,
    id: string,
    batchQuantityKg?: number,
  ) {
    const row = await this.getOrThrow(farmId, id);
    if (row.items.length === 0) {
      throw new BadRequestException(
        'Cannot finalize an empty concentration — add feed lines first',
      );
    }

    const effById = await this.effectiveLineMap(farmId, row.items);
    const lines = this.formulaLines(row.items);
    const { totals } = computeTotals(lines, effById);
    const totalAsFedKg = row.items.reduce((sum, i) => sum + i.amountKg, 0);

    if (totalAsFedKg <= 0 || totals.dm_kg <= 0) {
      throw new BadRequestException(
        'Concentration has no measurable dry matter to promote',
      );
    }

    // A recipe may be *built* (virtual formulation) from items the farm has no stock of, but it can
    // only be *finalized* from inventory the farm actually holds — finalize never buys anything and
    // needs no wallet (the purchase already happened, in Inventory). A line whose item/batch is gone
    // blocks with its name; a stock shortfall surfaces as a clear error from the draw plan
    // (`inventoryCheck` returns the same facts for the UI).
    const inventory = await this.resolveInventoryLines(farmId, row.items);
    const missing = inventory.filter((l) => l.status === 'MISSING');
    if (missing.length > 0) {
      throw new BadRequestException(
        `Not in inventory yet: ${missing.map((m) => m.name).join(', ')}. Add ${missing.length === 1 ? 'it' : 'them'} to Inventory before finalizing.`,
      );
    }
    const resolvedItems = row.items.map((it) => {
      const hit = inventory.find((l) => l.item.id === it.id);
      // A promoted-concentrate item is physically held as its concentrate's prepared batch.
      return hit?.source === 'MATCHED'
        ? {
            ...it,
            feedItemId: hit.feedItemId,
            feedItemBatchId: null,
            feedStockId: hit.feedStockId,
          }
        : it;
    });

    // RAKHAL-423: resolve each line's batch (validates sufficiency + self-consumption, fail-fast
    // before anything is written); the batch's own real cost prices the produced stock.
    const deductions = await this.resolveBatchDeductions(
      farmId,
      userId,
      row.id,
      resolvedItems,
      effById,
    );
    const correctedTotalCostTk = round2(deductions.linkedCostTk);

    let promotedItem: ReturnType<typeof this.mapPromotedItem> | null = null;
    let stock: Awaited<
      ReturnType<typeof this.feedStock.produceFromConcentration>
    > | null = null;
    if (row.kind === 'CONCENTRATE_TEMPLATE') {
      // RAKHAL-421: every finalize also produces a fresh FeedStock batch — a distinct physical
      // lot, not an upsert like the item promotion. Promotion + batch deductions + stock run in ONE
      // transaction (W-atomic): a failure in the stock step can no longer leave a promoted item
      // behind with no batch.
      const qtyKg = batchQuantityKg ?? totalAsFedKg;
      if (qtyKg <= 0) {
        throw new BadRequestException(
          'batchQuantityKg must be greater than zero',
        );
      }
      const done = await this.prisma.$transaction(async (tx) => {
        const item = await this.upsertPromotedItem(
          tx,
          farmId,
          userId,
          row,
          totals,
          totalAsFedKg,
          { createIfMissing: true },
        );
        await this.applyBatchDeductions(farmId, userId, tx, deductions);
        const produced = await this.feedStock.produceFromConcentration(
          farmId,
          userId,
          {
            concentrationId: row.id,
            version: 1,
            qtyKg,
            costTk: correctedTotalCostTk,
            nutrition: this.buildStockNutritionSnapshot(totals, totalAsFedKg),
            kind: 'CONCENTRATE_TEMPLATE',
          },
          tx,
        );
        return { item, produced };
      });
      stock = done.produced;
      if (done.item) {
        this.log.info(
          'Feed concentration promoted/refreshed into a zero-stock feed item',
          {
            farmId,
            concentrationId: row.id,
            feedItemId: done.item.id,
            userId,
          },
        );
        promotedItem = this.mapPromotedItem(done.item.feedItem);
      }
      this.log.info('Concentrate Mixer finalize produced a FeedStock batch', {
        farmId,
        concentrationId: row.id,
        stockId: stock.id,
        qtyKg,
        userId,
      });
    }

    // RAKHAL-354: `JournalService.postJournal` (above) debits Inventory (ledger code `1200`, the
    // asset `FeedStock` becomes), credits the resolved `FinancialAccount` — deliberately NOT
    // `ExpenseService.recordExpense`: a produced batch becomes `FeedStock`, a real inventory asset
    // (mirrors `PurchaseService.createPurchase`'s own Inventory-debit treatment for a
    // Medicine/FeedItem/Equipment purchase), not a consumed expense — booking it as an expense
    // would double-count once real feed-consumption costing exists. RAKHAL-393 (closes RD-066):
    // `financialAccountId` comes straight from the frontend's `AccountPicker`. Always paid in
    // full immediately (no partial-payment/Payable concept exists for this route).
    if (row.kind === 'FEED_MIXTURE') {
      stock = await this.prisma.$transaction(async (tx) => {
        await this.applyBatchDeductions(farmId, userId, tx, deductions);
        return this.feedStock.produceFromConcentration(
          farmId,
          userId,
          {
            concentrationId: row.id,
            version: 1,
            qtyKg: totalAsFedKg,
            costTk: correctedTotalCostTk,
            // RAKHAL-327: batch nutrient snapshot, same back-derivation math as
            // `buildPromotedNutrition` (a Concentrate Mixer's promoted-item path) —
            // this is the recipe's on-paper composition, not a lab measurement, hence the
            // service-side `nutritionSource: REFERENCE` default.
            nutrition: this.buildStockNutritionSnapshot(totals, totalAsFedKg),
            kind: 'FEED_MIXTURE',
          },
          tx,
        );
      });
    }

    // Auto-checkpoint on first finalize (2026-08-13) — every produced TMR batch should have
    // at least one traceable version, even if the farmer never explicitly clicked "Save as
    // Template" first. No-op if a version already exists (explicit saves take priority).
    if (row.kind === 'FEED_MIXTURE') {
      const hasVersion = await this.prisma.feedConcentrationVersion.findFirst({
        where: { concentrationId: row.id },
        select: { id: true },
      });
      if (!hasVersion) {
        await this.saveAsVersion(farmId, userId, row.id);
      }
    }

    return {
      concentration_id: row.id,
      stock,
      feed_item: promotedItem,
      // Kept (always null) so existing clients reading `finance` don't break — finalize no longer
      // posts money; the purchase happened in Inventory.
      finance: null,
    };
  }

  /**
   * Which of this recipe's lines are backed by inventory the farm owns (and which are not) — the
   * same check `finalize` enforces, so the UI can show the farmer exactly what to add first.
   * Every line names a live feed item or prepared batch; `available_kg` is that source's current stock
   * (0 for an item the farm holds none of — it can still be formulated, just not finalized).
   */
  async inventoryCheck(farmId: string, id: string) {
    const row = await this.getOrThrow(farmId, id);
    const lines = await this.resolveInventoryLines(farmId, row.items);

    // Total needed per stocked source (a feed item or a prepared batch can back several lines).
    const neededBySource = new Map<
      string,
      { name: string; neededKg: number; availableKg: number | null }
    >();
    for (const l of lines) {
      const sourceKey = l.feedItemId ?? l.feedStockId;
      if (!sourceKey) continue;
      const prev = neededBySource.get(sourceKey);
      neededBySource.set(sourceKey, {
        name: l.name,
        neededKg: (prev?.neededKg ?? 0) + l.item.amountKg,
        availableKg: l.availableKg,
      });
    }
    const shortfalls = [...neededBySource.values()]
      .filter((n) => n.availableKg != null && n.neededKg > n.availableKg)
      .map((n) => ({
        name: n.name,
        needed_kg: round2(n.neededKg),
        available_kg: round2(n.availableKg as number),
      }));

    const missing = lines
      .filter((l) => l.status === 'MISSING')
      .map((l) => ({
        feed_item_id: l.item.feedItemId,
        feed_stock_id: l.item.feedStockId,
        name: l.name,
        amount_kg: l.item.amountKg,
        feed_class: l.feedClass,
        feed_sub_type: l.feedSubType,
        is_prepared_feed: l.isPreparedFeed,
      }));

    return {
      can_finalize: missing.length === 0 && shortfalls.length === 0,
      lines: lines.map((l) => ({
        name: l.name,
        amount_kg: l.item.amountKg,
        status: l.status,
        feed_item_id: l.feedItemId,
        feed_stock_id: l.feedStockId,
        available_kg: l.availableKg,
      })),
      missing,
      shortfalls,
    };
  }

  private async resolveInventoryLines(
    farmId: string,
    items: FeedConcentrationItem[],
  ) {
    const linkedItemIds = [
      ...new Set(
        items.filter((i) => i.feedItemId).map((i) => i.feedItemId as string),
      ),
    ];
    const linkedStockIds = items
      .filter((i) => !i.feedItemId && i.feedStockId)
      .map((i) => i.feedStockId as string);

    // RAKHAL-450: a product's stock is the sum of its live lots (it has no stock column of its own).
    const lotsInclude = {
      unit: true,
      batches: { where: { deletedAt: null }, select: { currentStock: true } },
    } satisfies Prisma.FeedItemInclude;
    type FeedItemWithUnit = Prisma.FeedItemGetPayload<{
      include: typeof lotsInclude;
    }>;
    const stockOf = (fi: FeedItemWithUnit) =>
      fi.batches.reduce((sum, b) => sum + b.currentStock, 0);
    const feedItems: FeedItemWithUnit[] = linkedItemIds.length
      ? await this.prisma.feedItem.findMany({
          where: { farmId, deletedAt: null, id: { in: linkedItemIds } },
          include: lotsInclude,
        })
      : [];
    const stocks: { id: string; currentStockKg: number }[] =
      linkedStockIds.length
        ? await this.prisma.feedStock.findMany({
            where: { farmId, id: { in: linkedStockIds }, deletedAt: null },
            select: { id: true, currentStockKg: true },
          })
        : [];
    // An item promoted from a Concentrate Mixer is physically held as that concentrate's prepared
    // batches (`FeedStock`), not as purchased lots — resolve it to the fullest one.
    const sourceConcentrationIds = feedItems
      .map((i) => i.sourceConcentrationId)
      .filter((v): v is string => v != null);
    const preparedStocks: {
      id: string;
      sourceConcentrationId: string | null;
      currentStockKg: number;
    }[] = sourceConcentrationIds.length
      ? await this.prisma.feedStock.findMany({
          where: {
            farmId,
            deletedAt: null,
            currentStockKg: { gt: 0 },
            sourceConcentrationId: { in: sourceConcentrationIds },
          },
          select: {
            id: true,
            sourceConcentrationId: true,
            currentStockKg: true,
          },
        })
      : [];
    const bestPreparedByConcentration = new Map<
      string,
      (typeof preparedStocks)[number]
    >();
    for (const s of preparedStocks) {
      if (!s.sourceConcentrationId) continue;
      const cur = bestPreparedByConcentration.get(s.sourceConcentrationId);
      if (!cur || s.currentStockKg > cur.currentStockKg) {
        bestPreparedByConcentration.set(s.sourceConcentrationId, s);
      }
    }
    const names = await this.lotResolver.lineNames(farmId, items.map(lineRef));

    const kgOf = (fi: FeedItemWithUnit) => {
      const kgPerUnit = resolveKgPerUnit(fi.unit, fi.kgPerUnit);
      return kgPerUnit && kgPerUnit > 0 ? stockOf(fi) * kgPerUnit : null;
    };
    const itemById = new Map(feedItems.map((f) => [f.id, f] as const));
    const stockById = new Map(stocks.map((s) => [s.id, s] as const));

    return items.map((item) => {
      const fi = item.feedItemId ? itemById.get(item.feedItemId) : undefined;
      const name =
        names.get(lineKey(lineRef(item))) ?? fi?.name ?? 'Unknown feed';
      const base = {
        item,
        name,
        feedClass: fi?.feedClass ?? null,
        feedSubType: fi?.feedSubType ?? null,
        // Made from a Concentrate Mixer — restocked by finalizing that concentrate, not by buying.
        isPreparedFeed:
          Boolean(fi?.sourceConcentrationId) || !!item.feedStockId,
      };
      // A zero-kg line consumes nothing, so it needs nothing in stock.
      if (item.amountKg <= 0) {
        return {
          ...base,
          status: 'IN_INVENTORY' as const,
          source: null,
          feedItemId: null,
          feedStockId: null,
          availableKg: null,
        };
      }
      if (item.feedItemId && fi) {
        if (fi.sourceConcentrationId) {
          const st = bestPreparedByConcentration.get(fi.sourceConcentrationId);
          if (st) {
            return {
              ...base,
              status: 'IN_INVENTORY' as const,
              source: 'MATCHED' as const,
              feedItemId: null,
              feedStockId: st.id,
              availableKg: st.currentStockKg,
            };
          }
          // No prepared batch left: still a real item, just nothing to draw — reported as 0 available.
          return {
            ...base,
            status: 'IN_INVENTORY' as const,
            source: 'LINKED' as const,
            feedItemId: fi.id,
            feedStockId: null,
            availableKg: 0,
          };
        }
        return {
          ...base,
          status: 'IN_INVENTORY' as const,
          source: 'LINKED' as const,
          feedItemId: fi.id,
          feedStockId: null,
          availableKg: kgOf(fi),
        };
      }
      if (!item.feedItemId && item.feedStockId) {
        const st = stockById.get(item.feedStockId);
        if (st) {
          return {
            ...base,
            status: 'IN_INVENTORY' as const,
            source: 'LINKED' as const,
            feedItemId: null,
            feedStockId: st.id,
            availableKg: st.currentStockKg,
          };
        }
      }
      return {
        ...base,
        status: 'MISSING' as const,
        source: null,
        feedItemId: null,
        feedStockId: null,
        availableKg: null,
      };
    });
  }

  /**
   * Explicit-checkpoint versioning (2026-08-13, user request — "develop his existing ration
   * day by day... save it as template"), `FEED_MIXTURE` only: a Concentrate Mixer stays
   * live-sync-only, never versioned (see `FeedConcentration.versionNumber`'s doc comment).
   * Freezes the current recipe lines + cost into a `FeedConcentrationVersion` row and
   * bumps `versionNumber` — day-to-day edits between checkpoints stay live-sync, only an
   * explicit save (or a first `finalize()`, see that method) creates a checkpoint.
   */
  async saveAsVersion(
    farmId: string,
    userId: string,
    id: string,
    name?: string,
  ) {
    const row = await this.getOrThrow(farmId, id);
    if (row.kind !== 'FEED_MIXTURE') {
      throw new BadRequestException(
        'Only a Total Mixed Ration can be versioned — a Concentrate Mixer stays live-sync',
      );
    }
    if (row.items.length === 0) {
      throw new BadRequestException(
        'Cannot version an empty concentration — add feed lines first',
      );
    }

    const [effById, nameByKey] = await Promise.all([
      this.effectiveLineMap(farmId, row.items),
      this.lotResolver.lineNames(farmId, row.items.map(lineRef)),
    ]);
    const lines = this.formulaLines(row.items);
    const { totals } = computeTotals(lines, effById);

    const nextVersionNumber = row.versionNumber;
    const snapshotItems = row.items.map((i) => {
      const key = lineKey(lineRef(i));
      return {
        feedItemId: i.feedItemId,
        feedStockId: i.feedStockId,
        feedName: nameByKey.get(key) ?? key,
        amountKg: i.amountKg,
        pricePerKg: effById.get(key)?.pricePerKg ?? 0,
      };
    });

    const [version] = await this.prisma.$transaction([
      this.prisma.feedConcentrationVersion.create({
        data: {
          farmId,
          concentrationId: id,
          versionNumber: nextVersionNumber,
          name,
          snapshotItems,
          totalCostPerDay: totals.total_cost_tk,
          createdBy: userId,
        },
      }),
      this.prisma.feedConcentration.update({
        where: { id },
        data: { versionNumber: nextVersionNumber + 1 },
      }),
    ]);

    this.log.info('Feed concentration version saved', {
      farmId,
      concentrationId: id,
      versionNumber: version.versionNumber,
    });
    return {
      id: version.id,
      version_number: version.versionNumber,
      name: version.name,
      total_cost_per_day: version.totalCostPerDay,
      created_at: version.createdAt,
    };
  }

  async listVersions(farmId: string, id: string) {
    await this.getOrThrow(farmId, id);
    const rows = await this.prisma.feedConcentrationVersion.findMany({
      where: { farmId, concentrationId: id },
      orderBy: { versionNumber: 'desc' },
    });
    return rows.map((v) => ({
      id: v.id,
      version_number: v.versionNumber,
      name: v.name,
      items: v.snapshotItems,
      total_cost_per_day: v.totalCostPerDay,
      created_at: v.createdAt,
    }));
  }

  /** Scale a draft formula's amounts so total DM meets the requirement (§12.4). */
  async normalize(farmId: string, dto: NormalizeConcentrationDto) {
    this.assertLineIdentity(dto.items);
    const effById = await this.effectiveLineMap(farmId, dto.items);
    // RAKHAL-411: the farm's own tuned model, not the built-in defaults — otherwise a
    // farm that adjusted its settings would still be balanced against stock numbers here.
    const settings = await this.requirementSettings.resolve(farmId);
    const req = computeRequirements(
      {
        weightKg: dto.weightKg,
        milkTargetL: dto.milkTargetL,
        milkFatPct: dto.milkFatPct,
      },
      settings,
    );
    const lines = this.formulaLines(dto.items);
    const normalized = normalize(lines, req, effById);
    const comp = computeTotals(normalized, effById);
    const dtoByKey = new Map(dto.items.map((i) => [lineKey(lineRef(i)), i]));
    return {
      requirements: this.reqShape(req),
      items: normalized.map((l) => ({
        feed_item_id: dtoByKey.get(l.lineKey)?.feedItemId ?? null,
        feed_item_batch_id: dtoByKey.get(l.lineKey)?.feedItemBatchId ?? null,
        feed_stock_id: dtoByKey.get(l.lineKey)?.feedStockId ?? null,
        amount_kg: l.amountKg,
      })),
      totals: comp.totals,
      balance_score: balanceScore(comp.totals, req),
    };
  }

  // ---- internals ----------------------------------------------------------

  private async enrich(
    farmId: string,
    row: ConcentrationWithItems,
    detailed = false,
    finalizedIds?: Set<string>,
    /** Pre-resolved by the caller for a batch; omit and this row resolves its own. */
    requirement?: Requirements | null,
    /** Likewise for line pricing and nutrition (RD-079) — the list path resolves the whole
     * page's lines once instead of queries per row. Keyed by line key, so one shared map serves
     * every row; single-row callers still resolve their own. */
    effByIdForBatch?: Map<string, EffectiveFeed>,
    /** W1: pre-resolved group target (the list path batches them); omit and a GROUP row resolves its own. */
    groupTargetForBatch?: GroupTarget | null,
  ) {
    const groupTarget: GroupTarget | null =
      row.targetType === 'GROUP' && row.animalGroupId
        ? (groupTargetForBatch ??
          (
            await this.feedRequirements.groupTargets(farmId, [
              row.animalGroupId,
            ])
          ).get(row.animalGroupId) ??
          null)
        : null;
    const effById =
      effByIdForBatch ?? (await this.effectiveLineMap(farmId, row.items));
    const lines = this.formulaLines(row.items);
    const comp = computeTotals(lines, effById);

    // RAKHAL-411 (completed): the requirement now comes from the live cow record — her weight,
    // body condition, gestation days and 7-day milk average — rather than the target weight/milk
    // frozen into the ration when it was created. A saved ration and
    // `GET /feed/requirements?cattleId=` for the same animal therefore agree, which they did not
    // before. Callers pass it in pre-resolved so the list path resolves the whole page in one
    // batch instead of once per row.
    const req: Requirements | null =
      requirement !== undefined
        ? requirement
        : ((
            await this.feedRequirements.resolveForConcentrations(
              farmId,
              [row],
              groupTarget
                ? new Map([[groupTarget.groupId, groupTarget]])
                : undefined,
            )
          ).get(row.id) ?? null);
    const balance = req ? balanceScore(comp.totals, req) : null;

    const base = {
      id: row.id,
      kind: row.kind,
      name: row.name,
      target_type: row.targetType,
      cattle_id: row.cattleId,
      animal_group_id: row.animalGroupId,
      // group_removed: the group was deleted, so no requirement until a new group is chosen.
      ...this.feedRequirements.groupShape(groupTarget),
      duration_days: row.durationDays,
      target_weight_kg: row.targetWeightKg,
      target_milk_l: row.targetMilkL,
      totals: comp.totals,
      balance_score: balance,
      requirements: req ? this.reqShape(req) : null,
      is_finalized: finalizedIds?.has(row.id) ?? false,
      created_at: row.createdAt,
    };
    if (!detailed) return base;

    const lineNames = await this.lotResolver.lineNames(
      farmId,
      row.items.map(lineRef),
    );
    // RAKHAL-422: batch link lives on the raw `FeedConcentrationItem` row, not on
    // `computeTotals`'s output — keyed by `lineKey` (not index: `computeTotals` silently
    // skips a line whose source has no resolvable nutrition, so the two arrays can differ in
    // length; last-write-wins is fine here since two lines sharing one key is already an
    // edge case the formula math itself doesn't disambiguate).
    const rowByKey = new Map(row.items.map((i) => [lineKey(lineRef(i)), i]));
    return {
      ...base,
      lines: comp.items.map((it) => ({
        name: lineNames.get(it.lineKey) ?? null,
        amount_kg: it.amount_kg,
        dm_kg: it.dm_kg,
        cp_kg: it.cp_kg,
        me_mj: it.me_mj,
        ndf_kg: it.ndf_kg,
        fat_kg: it.fat_kg,
        rdp_kg: it.rdp_kg,
        rup_kg: it.rup_kg,
        starch_kg: it.starch_kg,
        adf_kg: it.adf_kg,
        calcium_kg: it.calcium_kg,
        phosphorus_kg: it.phosphorus_kg,
        tdn_kg: it.tdn_kg,
        cost_tk: it.cost_tk,
        feed_item_id: rowByKey.get(it.lineKey)?.feedItemId ?? null,
        feed_item_batch_id: rowByKey.get(it.lineKey)?.feedItemBatchId ?? null,
        feed_stock_id: rowByKey.get(it.lineKey)?.feedStockId ?? null,
      })),
    };
  }

  /** Nutrition + price per recipe line, keyed by `lineKey` — from the item's profile (or a pinned lot /
   * prepared batch), independent of stock. */
  private effectiveLineMap(
    farmId: string,
    items: LineLike[],
  ): Promise<Map<string, EffectiveFeed>> {
    return this.lotResolver.effectiveLines(farmId, items.map(lineRef));
  }

  /** The formula-math view of saved/draft lines: keyed by `lineKey`. */
  private formulaLines(items: LineLike[]): FormulaLine[] {
    return items.map((i) => ({
      lineKey: lineKey(lineRef(i)),
      amountKg: i.amountKg,
    }));
  }

  /** Back-derives per-DM/per-CP nutrient rates from a formula's computed totals onto the profile
   * values a promoted `FeedItem` needs — shared by `finalize()` and `refreshPromotedItemIfExists()` so
   * the two call sites can never drift. Price is Tk per kg (the promoted item is kg-based). */
  private buildPromotedNutrition(
    totals: FormulaTotals,
    totalAsFedKg: number,
  ): { values: NutritionValues; pricePerKg: number } {
    return {
      values: toNutritionValues(
        this.buildStockNutritionSnapshot(totals, totalAsFedKg),
      ),
      pricePerKg: totalAsFedKg > 0 ? totals.total_cost_tk / totalAsFedKg : 0,
    };
  }

  /** RAKHAL-327: the DM/CP back-derivation shared by the promoted item and the produced stock batch. */
  private buildStockNutritionSnapshot(
    totals: FormulaTotals,
    totalAsFedKg: number,
  ): StockNutritionSnapshot {
    const pctOfDm = (kg: number) =>
      totals.dm_kg > 0 ? (kg / totals.dm_kg) * 100 : 0;
    const pctOfCp = (kg: number) =>
      totals.cp_kg > 0 ? (kg / totals.cp_kg) * 100 : 0;
    return {
      dmPct: (totalAsFedKg > 0 ? totals.dm_kg / totalAsFedKg : 0) * 100,
      cpPct: pctOfDm(totals.cp_kg),
      meMjPerKgDm: totals.dm_kg > 0 ? totals.me_mj / totals.dm_kg : 0,
      fatPct: pctOfDm(totals.fat_kg),
      ndfPct: pctOfDm(totals.ndf_kg),
      rdpPct: pctOfCp(totals.rdp_kg),
      rupPct: pctOfCp(totals.rup_kg),
      starchPct: pctOfDm(totals.starch_kg),
      adfPct: pctOfDm(totals.adf_kg),
      calciumPct: pctOfDm(totals.calcium_kg),
      phosphorusPct: pctOfDm(totals.phosphorus_kg),
      tdnPct: pctOfDm(totals.tdn_kg),
    };
  }

  private mapPromotedItem(
    item: FeedItem & { nutritionProfile: NutritionProfile },
  ) {
    const p = item.nutritionProfile;
    return {
      id: item.id,
      name: item.name,
      source_concentration_id: item.sourceConcentrationId,
      effective_price_per_kg: item.defaultCostPerUnit ?? 0,
      nutrition: {
        dm_pct: p.dmPct,
        cp_pct: p.cpPct,
        me_mj_per_kg_dm: p.meMjPerKgDm,
        fat_pct: p.fatPct,
        ndf_pct: p.ndfPct,
        rdp_pct: p.rdpPct,
        rup_pct: p.rupPct,
        starch_pct: p.starchPct,
        adf_pct: p.adfPct,
        calcium_pct: p.calciumPct,
        phosphorus_pct: p.phosphorusPct,
        tdn_pct: p.tdnPct,
      },
    };
  }

  /**
   * Upserts the zero-stock `FeedItem` promoted from a concentrate (unique `sourceConcentrationId`).
   * Nutrition + price are computed from the recipe totals; a changed nutrition appends a new immutable
   * profile (history kept) and repoints the item, an unchanged one is left alone. With
   * `createIfMissing: false` (live-sync on a plain edit) it only refreshes an item that already exists —
   * a never-finalized template stays un-promoted until the farmer deliberately finalizes.
   */
  private async upsertPromotedItem(
    tx: Prisma.TransactionClient,
    farmId: string,
    userId: string,
    row: ConcentrationWithItems,
    totals: FormulaTotals,
    totalAsFedKg: number,
    opts: { createIfMissing: boolean },
  ) {
    const existing = await tx.feedItem.findFirst({
      where: { farmId, sourceConcentrationId: row.id },
      include: { nutritionProfile: true },
    });
    if (!existing && !opts.createIfMissing) return null;

    const { values, pricePerKg } = this.buildPromotedNutrition(
      totals,
      totalAsFedKg,
    );
    const note = 'Computed from the concentrate recipe.';
    const keep =
      existing &&
      diffNutrition(
        this.lotResolver.toValues(existing.nutritionProfile),
        values,
      ).length === 0;
    const profile = keep
      ? existing.nutritionProfile
      : await this.profiles.create(
          farmId,
          userId,
          {
            values,
            nutritionSource: 'REFERENCE',
            note,
            supersedesId: existing?.nutritionProfileId ?? null,
            trusted: true,
          },
          tx,
        );

    if (existing) {
      const feedItem = await tx.feedItem.update({
        where: { id: existing.id },
        data: {
          name: row.name,
          nutritionProfileId: profile.id,
          defaultCostPerUnit: pricePerKg,
          deletedAt: null,
        },
        include: { nutritionProfile: true },
      });
      return { id: feedItem.id, feedItem };
    }
    const kg = await tx.unit.findFirst({
      where: { symbol: 'kg', farmId: null },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    if (!kg) {
      throw new BadRequestException(
        'The kg unit is missing from the unit catalogue',
      );
    }
    const feedItem = await tx.feedItem.create({
      data: {
        farmId,
        name: row.name,
        feedClass: 'CONCENTRATE',
        feedSubType: 'COMPOUND_PELLET',
        unitId: kg.id,
        nutritionProfileId: profile.id,
        defaultCostPerUnit: pricePerKg,
        sourceConcentrationId: row.id,
        createdBy: userId,
      },
      include: { nutritionProfile: true },
    });
    return { id: feedItem.id, feedItem };
  }

  /** Live-sync half (see `update()`): if this template was already finalized at least once (its promoted
   * item exists), refresh that item to match the just-saved formula. **Never creates one.** No-ops when
   * the edit left the formula with no measurable dry matter (same guard as `finalize()`) rather than
   * writing zeroed-out nutrition onto an item that is still actively referenced. */
  private async refreshPromotedItemIfExists(
    farmId: string,
    userId: string | undefined,
    row: ConcentrationWithItems,
  ) {
    const effById = await this.effectiveLineMap(farmId, row.items);
    const { totals } = computeTotals(this.formulaLines(row.items), effById);
    const totalAsFedKg = row.items.reduce((sum, i) => sum + i.amountKg, 0);
    if (totalAsFedKg <= 0 || totals.dm_kg <= 0) return;
    await this.prisma.$transaction((tx) =>
      this.upsertPromotedItem(
        tx,
        farmId,
        userId ?? row.createdBy,
        row,
        totals,
        totalAsFedKg,
        { createIfMissing: false },
      ),
    );
  }

  /** Exactly one source per line: an inventory item (optionally pinned to a lot) or a prepared batch. */
  private assertLineIdentity(
    items: { feedItemId?: string; feedStockId?: string }[],
  ) {
    for (const item of items) {
      if (!item.feedItemId && !item.feedStockId) {
        throw new BadRequestException(
          'Each line needs a feedItemId (inventory item) or a feedStockId (prepared batch)',
        );
      }
    }
  }

  /** RAKHAL-425: a Total Mixed Ration must build on at least one finalized Concentrate Mixer — a line
   * on its promoted item (`FeedItem.sourceConcentrationId != null`) or on a concentrate's prepared
   * batch. A concentrate only becomes referenceable once finalized at least once (promotion happens in
   * `finalize()`), which is why the error names that path. */
  private async assertHasConcentrateDerivedLine(
    farmId: string,
    items: { feedItemId?: string; feedStockId?: string }[],
  ) {
    const itemIds = [
      ...new Set(
        items.map((i) => i.feedItemId).filter((id): id is string => !!id),
      ),
    ];
    const stockIds = [
      ...new Set(
        items
          .filter((i) => !i.feedItemId)
          .map((i) => i.feedStockId)
          .filter((id): id is string => !!id),
      ),
    ];
    const [promoted, prepared] = await Promise.all([
      itemIds.length
        ? this.prisma.feedItem.count({
            where: {
              farmId,
              id: { in: itemIds },
              sourceConcentrationId: { not: null },
            },
          })
        : 0,
      stockIds.length
        ? this.prisma.feedStock.count({
            where: {
              farmId,
              id: { in: stockIds },
              kind: 'CONCENTRATE_TEMPLATE',
            },
          })
        : 0,
    ]);
    if (promoted + prepared === 0) {
      throw new BadRequestException(
        'A Total Mixed Ration requires at least one line using a finalized Concentrate Mixer — build and finalize a Concentrate Mixer first, then reference its feed item here',
      );
    }
  }

  /** RAKHAL-422: validates each line's optional batch link — at most one of
   * `feedItemId`/`feedStockId`, the referenced item/batch is farm-owned and not soft-deleted, and a
   * prepared batch is a concentrate's. Batched (not per-line) to avoid N+1 on a multi-line recipe. */
  private async assertBatchLinks(
    farmId: string,
    items: {
      feedItemId?: string;
      feedItemBatchId?: string;
      feedStockId?: string;
    }[],
  ) {
    for (const item of items) {
      if (item.feedItemId && item.feedStockId) {
        throw new BadRequestException(
          `Line for ${item.feedItemId} cannot link both an inventory item and a prepared batch — pick one`,
        );
      }
      if (item.feedItemBatchId && !item.feedItemId) {
        throw new BadRequestException(
          'feedItemBatchId needs the feedItemId it belongs to',
        );
      }
    }

    // RAKHAL-447: a pinned lot must be a live lot of that very product, on this farm.
    const pins = items.filter((i) => i.feedItemBatchId);
    if (pins.length > 0) {
      const lots = await this.prisma.feedItemBatch.findMany({
        where: {
          farmId,
          deletedAt: null,
          id: { in: pins.map((i) => i.feedItemBatchId!) },
        },
        select: { id: true, feedItemId: true },
      });
      const lotById = new Map(lots.map((l) => [l.id, l]));
      for (const item of pins) {
        if (
          lotById.get(item.feedItemBatchId!)?.feedItemId !== item.feedItemId
        ) {
          throw new BadRequestException(
            `Batch ${item.feedItemBatchId} is not a live batch of feed item ${item.feedItemId}`,
          );
        }
      }
    }

    const feedItemIds = [
      ...new Set(items.filter((i) => i.feedItemId).map((i) => i.feedItemId!)),
    ];
    const feedStockIds = [
      ...new Set(items.filter((i) => i.feedStockId).map((i) => i.feedStockId!)),
    ];
    if (feedItemIds.length === 0 && feedStockIds.length === 0) return;

    const [feedItems, feedStocks]: [
      { id: string }[],
      { id: string; kind: FeedConcentrationKind }[],
    ] = await Promise.all([
      feedItemIds.length
        ? this.prisma.feedItem.findMany({
            where: { id: { in: feedItemIds }, farmId, deletedAt: null },
            select: { id: true },
          })
        : [],
      feedStockIds.length
        ? this.prisma.feedStock.findMany({
            where: { id: { in: feedStockIds }, farmId, deletedAt: null },
            select: { id: true, kind: true },
          })
        : [],
    ]);
    const feedItemById = new Map(feedItems.map((f) => [f.id, f]));
    const stockById = new Map(feedStocks.map((s) => [s.id, s]));

    for (const item of items) {
      if (item.feedItemId && !feedItemById.get(item.feedItemId)) {
        throw new BadRequestException(
          `Linked feed item ${item.feedItemId} not found`,
        );
      }
      if (item.feedStockId) {
        const linked = stockById.get(item.feedStockId);
        if (!linked) {
          throw new BadRequestException(
            `Linked feed stock ${item.feedStockId} not found`,
          );
        }
        if (linked.kind !== 'CONCENTRATE_TEMPLATE') {
          throw new BadRequestException(
            `Linked feed stock ${item.feedStockId} is not a concentrate batch`,
          );
        }
      }
    }
  }

  /**
   * RAKHAL-423/424: resolves what a finalize must deduct and how much it actually costs, given
   * each line's optional batch link (already validated by `assertBatchLinks` at create/update
   * time — this re-checks sufficiency against current stock, which can only be known now).
   * Applies to both kinds identically — a Concentrate Mixer with linked lines deducts them
   * exactly as a TMR does; there is no kind-specific branch here.
   *
   * 1. Sums each batch's total draw across every line that references it (two lines may share
   *    one batch).
   * 2. Self-consumption guard: a `feedStockId` produced by this same concentration is rejected —
   *    a recipe must not eat its own output.
   * 3. Validates sufficiency per batch — `FeedStockService.assertSufficientStock` (FeedStock) and
   *    `FeedDistributionService.computeFeedItemUsage` (FeedItem, which also resolves its real
   *    per-kg price) — before anything is written, same fail-fast-before-transaction convention
   *    `feed-distribution.service.ts`'s own `computeFeedItemUsage` doc comment describes.
   * 4. Prices the recipe from what is actually consumed (the draw plan's real FIFO cost) — this is
   *    `producedCostTk` accuracy for RAKHAL-423.
   */
  private async resolveBatchDeductions(
    farmId: string,
    userId: string,
    concentrationId: string,
    items: {
      amountKg: number;
      feedItemId: string | null;
      feedItemBatchId: string | null;
      feedStockId: string | null;
    }[],
    effById: Map<string, EffectiveFeed>,
  ): Promise<{
    linkedCostTk: number;
    unlinkedCostTk: number;
    feedItemDeductions: { feedItemId: string; plan: FeedDrawPlan }[];
    feedStockDeductions: { feedStockId: string; quantity: number }[];
  }> {
    // A line pinned to one lot draws only from it, so pinned and unpinned draws of the same product
    // are separate groups (RAKHAL-447).
    const groupKey = (feedItemId: string, pin: string | null) =>
      `${feedItemId}|${pin ?? ''}`;
    const feedItemQty = new Map<
      string,
      { feedItemId: string; pin: string | null; qty: number }
    >();
    const feedStockQty = new Map<string, number>();
    for (const item of items) {
      if (item.feedItemId) {
        const key = groupKey(item.feedItemId, item.feedItemBatchId);
        const prev = feedItemQty.get(key);
        feedItemQty.set(key, {
          feedItemId: item.feedItemId,
          pin: item.feedItemBatchId,
          qty: (prev?.qty ?? 0) + item.amountKg,
        });
      } else if (item.feedStockId) {
        feedStockQty.set(
          item.feedStockId,
          (feedStockQty.get(item.feedStockId) ?? 0) + item.amountKg,
        );
      }
    }

    const feedItemPricePerKg = new Map<string, number>();
    const feedItemDeductions: { feedItemId: string; plan: FeedDrawPlan }[] = [];
    for (const [key, { feedItemId, pin, qty }] of feedItemQty) {
      const usage = await this.feedDistribution.computeFeedItemUsage(
        farmId,
        feedItemId,
        qty,
        undefined,
        pin ?? undefined,
      );
      feedItemPricePerKg.set(key, usage.pricePerKg);
      feedItemDeductions.push({ feedItemId, plan: usage.plan });
    }

    const feedStockPricePerKg = new Map<string, number>();
    const feedStockDeductions: { feedStockId: string; quantity: number }[] = [];
    if (feedStockQty.size > 0) {
      const stocks = await this.prisma.feedStock.findMany({
        where: { id: { in: [...feedStockQty.keys()] } },
        select: {
          id: true,
          sourceConcentrationId: true,
          producedCostTk: true,
          producedQtyKg: true,
        },
      });
      for (const s of stocks) {
        if (s.sourceConcentrationId === concentrationId) {
          throw new BadRequestException(
            `Line links FeedStock ${s.id}, which this same concentration itself produced — a recipe cannot consume its own output`,
          );
        }
        feedStockPricePerKg.set(
          s.id,
          s.producedQtyKg > 0 ? s.producedCostTk / s.producedQtyKg : 0,
        );
      }
      await this.feedStock.assertSufficientStock(
        farmId,
        [...feedStockQty.entries()].map(([feedStockId, quantity]) => ({
          stockId: feedStockId,
          quantity,
        })),
      );
      for (const [feedStockId, quantity] of feedStockQty) {
        feedStockDeductions.push({ feedStockId, quantity });
      }
    }

    let linkedCostTk = 0;
    let unlinkedCostTk = 0;
    for (const item of items) {
      if (item.feedItemId) {
        linkedCostTk +=
          item.amountKg *
          (feedItemPricePerKg.get(
            groupKey(item.feedItemId, item.feedItemBatchId),
          ) ?? 0);
      } else if (item.feedStockId) {
        linkedCostTk +=
          item.amountKg * (feedStockPricePerKg.get(item.feedStockId) ?? 0);
      } else {
        const eff = effById.get(lineKey(lineRef(item)));
        unlinkedCostTk += item.amountKg * (eff?.pricePerKg ?? 0);
      }
    }

    return {
      linkedCostTk: round2(linkedCostTk),
      unlinkedCostTk: round2(unlinkedCostTk),
      feedItemDeductions,
      feedStockDeductions,
    };
  }

  /** Applies the deductions `resolveBatchDeductions` resolved, inside the caller's transaction
   * so a decrement and the `FeedStock` it produces commit or roll back together. */
  private async applyBatchDeductions(
    farmId: string,
    userId: string,
    tx: Prisma.TransactionClient,
    deductions: {
      feedItemDeductions: { feedItemId: string; plan: FeedDrawPlan }[];
      feedStockDeductions: { feedStockId: string; quantity: number }[];
    },
  ) {
    for (const d of deductions.feedItemDeductions) {
      for (const piece of d.plan.pieces) {
        await this.feedItems.applyFeedDraw(
          farmId,
          userId,
          d.feedItemId,
          {
            batchId: piece.batchId,
            quantityUnits: piece.quantityUnits,
            notes: 'Consumed by a concentrate/TMR batch',
          },
          tx,
        );
      }
    }
    for (const d of deductions.feedStockDeductions) {
      await this.feedStock.decrementForDistribution(
        farmId,
        userId,
        { stockId: d.feedStockId, quantity: d.quantity },
        tx,
      );
    }
  }

  private async validateTargets(farmId: string, cattleId?: string) {
    if (cattleId) {
      const cattle = await this.prisma.cattle.findFirst({
        where: { id: cattleId, ...activeHerd(farmId) },
        select: { id: true },
      });
      if (!cattle)
        throw new BadRequestException('Cattle must belong to the farm');
    }
  }

  /** W1: the group must be this farm's, not deleted, and have at least one active member. */
  private async validateGroupTarget(farmId: string, groupId?: string) {
    if (!groupId) {
      throw new BadRequestException('A group target requires animalGroupId');
    }
    const group = await this.prisma.animalGroup.findFirst({
      where: { id: groupId, farmId, deletedAt: null },
      select: { id: true },
    });
    if (!group) {
      throw new BadRequestException('Animal group must belong to the farm');
    }
    const members = await this.feedRequirements.groupMemberIds(farmId, groupId);
    if (members.length === 0) {
      throw new BadRequestException(
        'The animal group has no active animals to feed',
      );
    }
  }

  private async getOrThrow(
    farmId: string,
    id: string,
  ): Promise<ConcentrationWithItems> {
    const row = await this.prisma.feedConcentration.findFirst({
      where: { id, farmId, deletedAt: null },
      include: { items: true },
    });
    if (!row) throw new NotFoundException('Concentration template not found');
    return row;
  }

  private reqShape(req: Requirements) {
    return {
      dm_kg: req.dmKg,
      cp_kg: req.cpKg,
      me_mj: req.meMj,
      ndf_kg: req.ndfKg,
      fat_kg: req.fatKg,
    };
  }
}
