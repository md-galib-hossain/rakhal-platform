import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ExpenseCategory,
  LactationStatus,
  MilkDisposition,
  MilkSession,
  Prisma,
  SaleStatus,
} from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import {
  buildLactationCurve,
  DailyYield,
  trendPct,
} from '../../domain/lactation-curve';
import {
  CattleFinanceTotals,
  computeCattleFinance,
  filterUnreversedExpenses,
  resolveEffectiveMilkRate,
} from './cattle-finance-aggregation';
import { previousMonthScores } from 'src/modules/rating/application/aqr-rating.service';
import { withTreeBadges } from 'src/modules/rating/application/shown-badges';

/**
 * Read-only aggregator for the Cattle detail page tabs (PRD §8.5 / API §4):
 * Overview (Tab 1), Pedigree (Tab 5), and per-animal Finance (Tab 4). Reads the
 * already-built Milk / Finance / Reproduction tables directly via the global
 * Prisma client (same pattern as the Dashboard aggregator) — every query is
 * farm-scoped through the owning cattle row. Reproduction (Tab 2) and Health
 * (Tab 3) are served by their own modules' `*-summary` endpoints.
 */
@Injectable()
export class CattleDetailService {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: LoggerService,
  ) {
    this.log = this.logger.setContext(CattleDetailService.name);
  }

  // ---- Tab 1: Overview ----------------------------------------------------

  async overview(farmId: string, cattleId: string) {
    const cattle = await this.getCattleOrThrow(farmId, cattleId);
    const now = new Date();

    // Against last month's closing score (ADR-009), like the herd average in `CattleService.highlights()`.
    const aqrThen =
      (await previousMonthScores(this.prisma, farmId, cattle.id)).get(
        cattle.id,
      ) ?? null;

    const [weightRecords, bcsRecords, activeLactation, last14Days, lifetime] =
      await Promise.all([
        this.prisma.weightRecord.findMany({
          where: { cattleId },
          orderBy: { recordedDate: 'desc' },
          take: 24,
        }),
        this.prisma.bodyConditionScore.findMany({
          where: { cattleId },
          orderBy: { recordedDate: 'desc' },
          take: 24,
        }),
        this.prisma.lactation.findFirst({
          where: { cattleId, status: LactationStatus.ACTIVE },
          orderBy: { startDate: 'desc' },
          select: { startDate: true },
        }),
        // Last 14 production days of entries → split into this-week vs last-week.
        this.prisma.milkLogEntry.findMany({
          where: {
            cattleId,
            logDate: { gte: this.daysAgo(now, 14) },
          },
          select: { logDate: true, session: true, yieldL: true },
        }),
        this.prisma.milkLogEntry.findMany({
          where: { cattleId },
          select: { logDate: true, yieldL: true },
        }),
      ]);

    const dailyTotals = this.dailyTotals(last14Days);
    const last7 = this.sumOnOrAfter(dailyTotals, this.daysAgo(now, 7));
    const prev7 = this.sumBetween(
      dailyTotals,
      this.daysAgo(now, 14),
      this.daysAgo(now, 7),
    );

    const [latestWeight, priorWeight] = weightRecords;

    return {
      aqr_score: cattle.aqrScore,
      aqr_change_pct:
        cattle.aqrScore !== null && aqrThen !== null
          ? trendPct(cattle.aqrScore, aqrThen)
          : null,
      avg_daily_yield_7d: this.round(last7 / 7),
      yield_change_pct: trendPct(last7, prev7),
      last_weight_kg: latestWeight?.weightKg ?? cattle.lastWeightKg ?? null,
      weight_change_pct:
        latestWeight && priorWeight
          ? trendPct(latestWeight.weightKg, priorWeight.weightKg)
          : null,
      bcs_records: bcsRecords.map((r) => ({
        date: r.recordedDate,
        score: r.score,
      })),
      weight_history: weightRecords.map((r) => ({
        date: r.recordedDate,
        weight_kg: r.weightKg,
      })),
      lactation_curve: activeLactation
        ? buildLactationCurve(
            activeLactation.startDate,
            await this.curveYields(cattleId, activeLactation.startDate),
          )
        : [],
      lifetime_yield: this.lifetimeByYear(lifetime),
      recent_milk_records: this.recentMilkRecords(last14Days),
    };
  }

  // ---- Tab 5: Pedigree ----------------------------------------------------

  async pedigree(farmId: string, cattleId: string) {
    // Pedigree exception (RAKHAL-310, no `isActive` filter throughout this
    // method): the subject, its siblings, and its offspring must all resolve
    // even when archived/sold — pedigree history doesn't change on exit.
    const self = await this.prisma.cattle.findFirst({
      where: { id: cattleId, farmId },
      include: {
        farm: { select: { name: true } },
      },
    });
    if (!self) {
      this.log.warn('Cattle not found', { cattleId, farmId });
      throw new NotFoundException('Cattle not found');
    }

    const dam = self.motherId
      ? await this.getAncestors(self.motherId, 5, new Set([cattleId]))
      : null;
    const sire = self.fatherId
      ? await this.getAncestors(self.fatherId, 5, new Set([cattleId]))
      : {
          id: null,
          name: null,
          tag: null,
          gender: 'male',
          farm_name: null,
          is_external: true,
          dam: null,
          sire: null,
        };

    const siblings =
      self.motherId || self.fatherId
        ? await this.prisma.cattle.findMany({
            where: {
              farmId,
              id: { not: cattleId },
              OR: [
                ...(self.motherId ? [{ motherId: self.motherId }] : []),
                ...(self.fatherId ? [{ fatherId: self.fatherId }] : []),
              ],
            },
            orderBy: { tagNumber: 'asc' },
            select: {
              id: true,
              name: true,
              tagNumber: true,
              gender: true,
              motherId: true,
              fatherId: true,
              farm: { select: { name: true } },
            },
          })
        : [];

    const offspring = await this.prisma.cattle.findMany({
      where: { farmId, OR: [{ motherId: cattleId }, { fatherId: cattleId }] },
      orderBy: { tagNumber: 'asc' },
      select: {
        id: true,
        name: true,
        tagNumber: true,
        gender: true,
        dateOfBirth: true,
        farm: { select: { name: true } },
      },
    });

    return withTreeBadges(this.prisma, farmId, {
      self: {
        ...this.pedigreeNode(self),
        dam: dam ?? null,
        sire: sire ?? null,
      },
      dam,
      // Sire is external when no in-herd father is linked (PRD §8.4 free-text bull).
      sire: sire
        ? { ...sire, is_external: !self.fatherId }
        : {
            id: null,
            name: null,
            tag: null,
            gender: 'male',
            farm_name: null,
            is_external: true,
            dam: null,
            sire: null,
          },
      siblings: siblings.map((s) => ({
        ...this.pedigreeNode(s),
        relation:
          self.motherId &&
          self.fatherId &&
          s.motherId === self.motherId &&
          s.fatherId === self.fatherId
            ? 'full_sibling'
            : 'half_sibling',
      })),
      offspring: offspring.map((o) => ({
        id: o.id,
        name: o.name,
        tag: o.tagNumber,
        gender: o.gender,
        birth_date: o.dateOfBirth,
        farm_name: o.farm?.name ?? null,
      })),
    });
  }

  // ---- Tab 4: Finance (per-animal P&L) ------------------------------------

  async cattleFinance(
    farmId: string,
    cattleId: string,
    periodOrQuery?:
      | string
      | { period?: string; from?: string; to?: string; allTime?: boolean },
  ) {
    await this.getCattleOrThrow(farmId, cattleId);
    const query =
      typeof periodOrQuery === 'string'
        ? { period: periodOrQuery }
        : (periodOrQuery ?? {});
    const { start, end, label, chartAnchor } = this.resolveFinanceRange(query);

    // RAKHAL-352: single shared aggregation (`cattle-finance-aggregation.ts`)
    // — see that file's doc comment for exactly what's V2 vs a documented gap.
    const chartStart = this.monthsAgo(chartAnchor, 5);
    const isWithinChartWindow = start.getTime() >= chartStart.getTime();
    const effectiveMilkRatePromise = resolveEffectiveMilkRate(
      this.prisma,
      farmId,
      end,
    );

    const [
      externalTotals,
      animalSaleLines,
      rawBreedingExpenses,
      rawHealthExpenses,
      feedCostItems,
      milkEntries,
      effectiveMilkRate,
    ] = await Promise.all([
      isWithinChartWindow
        ? Promise.resolve(null)
        : computeCattleFinance(this.prisma, farmId, cattleId, start, end, {
            effectiveMilkRate: effectiveMilkRatePromise,
          }),
      // Last 6 months for the income-vs-cost chart (and totals when within window).
      this.prisma.animalSaleLine.findMany({
        where: {
          cattleId,
          saleLine: {
            sale: {
              farmId,
              status: SaleStatus.CONFIRMED,
              saleDate: { gte: chartStart, lt: end },
            },
          },
        },
        select: {
          saleLine: {
            select: { totalAmount: true, sale: { select: { saleDate: true } } },
          },
        },
      }),
      this.prisma.expense.findMany({
        where: {
          farmId,
          cattleId,
          category: ExpenseCategory.BREEDING,
          // A voided / edited-away breeding cost must not stay on the chart.
          voidedAt: null,
          expenseDate: { gte: chartStart, lt: end },
        },
        select: { id: true, amount: true, expenseDate: true },
      }),
      this.prisma.expense.findMany({
        where: {
          farmId,
          cattleId,
          category: ExpenseCategory.HEALTH,
          voidedAt: null,
          expenseDate: { gte: chartStart, lt: end },
        },
        select: { id: true, amount: true, expenseDate: true },
      }),
      this.prisma.feedDistributionCattleItem.findMany({
        where: {
          cattleId,
          voidedAt: null,
          costTk: { not: null },
          distribution: { farmId, distributedAt: { gte: chartStart, lt: end } },
        },
        select: {
          costTk: true,
          distribution: { select: { distributedAt: true } },
        },
      }),
      this.prisma.milkLogEntry.findMany({
        where: {
          cattleId,
          disposition: MilkDisposition.SALEABLE,
          logDate: { gte: chartStart, lt: end },
        },
        select: { yieldL: true, logDate: true },
      }),
      effectiveMilkRatePromise,
    ]);

    const unreversedExpenseIds = new Set(
      (
        await filterUnreversedExpenses(this.prisma, farmId, [
          ...rawBreedingExpenses,
          ...rawHealthExpenses,
        ])
      ).map((e) => e.id),
    );
    const breedingExpenses = rawBreedingExpenses.filter((e) =>
      unreversedExpenseIds.has(e.id),
    );
    const healthExpenses = rawHealthExpenses.filter((e) =>
      unreversedExpenseIds.has(e.id),
    );

    const totals =
      externalTotals ??
      this.computeTotalsFromWindow({
        start,
        end,
        animalSaleLines,
        breedingExpenses,
        healthExpenses,
        feedCostItems,
        milkEntries,
        effectiveMilkRate,
      });

    return {
      period: label,
      total_income: this.round(totals.totalIncome),
      total_cost: this.round(totals.totalCost),
      net_profit: this.round(totals.totalIncome - totals.totalCost),
      expense_breakdown: this.roundAll(totals.expense),
      income_breakdown: this.roundAll(totals.income),
      monthly_chart: this.monthlyChart({
        animalSaleLines,
        breedingExpenses,
        healthExpenses,
        feedCostItems,
        milkEntries,
        effectiveMilkRate,
        start: chartAnchor,
      }),
    };
  }

  // ---- internals ----------------------------------------------------------

  private async curveYields(
    cattleId: string,
    since: Date,
  ): Promise<DailyYield[]> {
    const rows = await this.prisma.milkLogEntry.findMany({
      where: { cattleId, logDate: { gte: since } },
      select: { logDate: true, yieldL: true },
    });
    return this.dailyTotals(rows);
  }

  private dailyTotals(
    rows: { logDate: Date; yieldL: number; session?: MilkSession }[],
  ): DailyYield[] {
    const byDay = new Map<number, number>();
    for (const row of rows) {
      const key = row.logDate.getTime();
      byDay.set(key, (byDay.get(key) ?? 0) + row.yieldL);
    }
    return [...byDay.entries()]
      .map(([time, totalL]) => ({ date: new Date(time), totalL }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  private recentMilkRecords(
    rows: { logDate: Date; session: MilkSession; yieldL: number }[],
  ) {
    // Group the last window's entries into per-day, per-session totals.
    const byDay = new Map<
      number,
      { morning_l: number; noon_l: number; evening_l: number; night_l: number }
    >();
    for (const row of rows) {
      const key = row.logDate.getTime();
      const day = byDay.get(key) ?? {
        morning_l: 0,
        noon_l: 0,
        evening_l: 0,
        night_l: 0,
      };
      day[this.sessionField(row.session)] += row.yieldL;
      byDay.set(key, day);
    }
    return [...byDay.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, 7)
      .map(([time, s]) => ({
        date: new Date(time),
        morning_l: this.round(s.morning_l),
        noon_l: this.round(s.noon_l),
        evening_l: this.round(s.evening_l),
        night_l: this.round(s.night_l),
        total_l: this.round(s.morning_l + s.noon_l + s.evening_l + s.night_l),
      }));
  }

  private sessionField(
    session: MilkSession,
  ): 'morning_l' | 'noon_l' | 'evening_l' | 'night_l' {
    switch (session) {
      case MilkSession.MORNING:
        return 'morning_l';
      case MilkSession.NOON:
        return 'noon_l';
      case MilkSession.EVENING:
        return 'evening_l';
      case MilkSession.NIGHT:
        return 'night_l';
    }
  }

  private lifetimeByYear(rows: { logDate: Date; yieldL: number }[]) {
    const byYear = new Map<number, number>();
    for (const row of rows) {
      const year = row.logDate.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? 0) + row.yieldL);
    }
    return [...byYear.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, total]) => ({ year, total_l: this.round(total) }));
  }

  private monthlyChart(params: {
    animalSaleLines: {
      saleLine: {
        totalAmount: number | { toString(): string };
        sale: { saleDate: Date };
      };
    }[];
    breedingExpenses: {
      amount: number | { toString(): string };
      expenseDate: Date;
    }[];
    healthExpenses: {
      amount: number | { toString(): string };
      expenseDate: Date;
    }[];
    feedCostItems: {
      costTk: number | null;
      distribution: { distributedAt: Date };
    }[];
    milkEntries: {
      yieldL: number;
      logDate: Date;
    }[];
    effectiveMilkRate: number;
    start: Date;
  }) {
    const {
      animalSaleLines,
      breedingExpenses,
      healthExpenses,
      feedCostItems,
      milkEntries,
      effectiveMilkRate,
      start,
    } = params;

    const months: { month: string; income: number; cost: number }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const m = this.monthsAgo(start, i);
      months.push({ month: this.monthLabel(m), income: 0, cost: 0 });
    }
    const index = new Map(months.map((m, i) => [m.month, i]));

    // Income: animal/calf sales
    for (const line of animalSaleLines) {
      const i = index.get(this.monthLabel(line.saleLine.sale.saleDate));
      if (i === undefined) continue;
      months[i].income += Number(line.saleLine.totalAmount);
    }

    // Income: milk production revenue
    if (effectiveMilkRate > 0) {
      for (const entry of milkEntries) {
        const i = index.get(this.monthLabel(entry.logDate));
        if (i === undefined) continue;
        months[i].income += entry.yieldL * effectiveMilkRate;
      }
    }

    // Cost: breeding expenses
    for (const e of breedingExpenses) {
      const i = index.get(this.monthLabel(e.expenseDate));
      if (i === undefined) continue;
      months[i].cost += Number(e.amount);
    }

    // Cost: health expenses
    for (const e of healthExpenses) {
      const i = index.get(this.monthLabel(e.expenseDate));
      if (i === undefined) continue;
      months[i].cost += Number(e.amount);
    }

    // Cost: feed distribution costs
    for (const f of feedCostItems) {
      if (f.costTk === null) continue;
      const i = index.get(this.monthLabel(f.distribution.distributedAt));
      if (i === undefined) continue;
      months[i].cost += f.costTk;
    }

    return months.map((m) => ({
      month: m.month,
      income: this.round(m.income),
      cost: this.round(m.cost),
    }));
  }

  private computeTotalsFromWindow(params: {
    start: Date;
    end: Date;
    animalSaleLines: {
      saleLine: {
        totalAmount: number | { toString(): string };
        sale: { saleDate: Date };
      };
    }[];
    breedingExpenses: {
      amount: number | { toString(): string };
      expenseDate: Date;
    }[];
    healthExpenses: {
      amount: number | { toString(): string };
      expenseDate: Date;
    }[];
    feedCostItems: {
      costTk: number | null;
      distribution: { distributedAt: Date };
    }[];
    milkEntries: {
      yieldL: number;
      logDate: Date;
    }[];
    effectiveMilkRate: number;
  }): CattleFinanceTotals {
    const startMs = params.start.getTime();
    const endMs = params.end.getTime();
    const inRange = (d: Date) => {
      const t = d.getTime();
      return t >= startMs && t < endMs;
    };

    let saleableLitres = 0;
    for (const entry of params.milkEntries) {
      if (inRange(entry.logDate)) saleableLitres += entry.yieldL;
    }
    const milkRevenue =
      saleableLitres > 0
        ? Math.round(saleableLitres * params.effectiveMilkRate * 100) / 100
        : 0;

    let calfSales = 0;
    for (const line of params.animalSaleLines) {
      if (inRange(line.saleLine.sale.saleDate)) {
        calfSales += Number(line.saleLine.totalAmount);
      }
    }

    let breeding = 0;
    for (const e of params.breedingExpenses) {
      if (inRange(e.expenseDate)) breeding += Number(e.amount);
    }

    let health = 0;
    for (const e of params.healthExpenses) {
      if (inRange(e.expenseDate)) health += Number(e.amount);
    }

    let feed = 0;
    for (const f of params.feedCostItems) {
      if (f.costTk !== null && inRange(f.distribution.distributedAt)) {
        feed += f.costTk;
      }
    }

    return {
      totalIncome: milkRevenue + calfSales,
      totalCost: feed + breeding + health,
      expense: { feed, health, breeding, others: 0 },
      income: { milk_sales: milkRevenue, calf_sales: calfSales },
    };
  }

  private sumOnOrAfter(daily: DailyYield[], from: Date) {
    return daily
      .filter((d) => d.date.getTime() >= from.getTime())
      .reduce((acc, d) => acc + d.totalL, 0);
  }

  private sumBetween(daily: DailyYield[], from: Date, to: Date) {
    return daily
      .filter(
        (d) =>
          d.date.getTime() >= from.getTime() && d.date.getTime() < to.getTime(),
      )
      .reduce((acc, d) => acc + d.totalL, 0);
  }

  private resolveFinanceRange(query: {
    period?: string;
    from?: string;
    to?: string;
    allTime?: boolean;
  }) {
    if (query.allTime) {
      const now = new Date();
      return {
        start: new Date(Date.UTC(2000, 0, 1)),
        end: new Date(now.getTime() + 86_400_000),
        label: 'all_time',
        chartAnchor: new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
        ),
      };
    }

    if (query.from || query.to) {
      if (query.from && query.to && query.from > query.to) {
        throw new BadRequestException('from must be on or before to');
      }
      const start = query.from
        ? new Date(`${query.from}T00:00:00.000Z`)
        : new Date(Date.UTC(2000, 0, 1));
      const end = query.to
        ? new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000)
        : new Date(Date.now() + 86_400_000);
      const anchorDate = query.to
        ? new Date(`${query.to}T00:00:00.000Z`)
        : new Date();
      return {
        start,
        end,
        label: `${query.from ?? ''}..${query.to ?? ''}`,
        chartAnchor: new Date(
          Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), 1),
        ),
      };
    }

    const range = this.monthRange(query.period);
    return { ...range, chartAnchor: range.start };
  }

  private monthRange(period?: string) {
    const now = new Date();
    let year = now.getUTCFullYear();
    let month = now.getUTCMonth();
    if (period && /^\d{4}-\d{2}$/.test(period)) {
      const [y, m] = period.split('-').map(Number);
      year = y;
      month = m - 1;
    }
    const start = new Date(Date.UTC(year, month, 1));
    const end = new Date(Date.UTC(year, month + 1, 1));
    return { start, end, label: this.monthLabel(start) };
  }

  private monthsAgo(from: Date, n: number) {
    return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - n, 1));
  }

  private monthLabel(date: Date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  private daysAgo(from: Date, n: number) {
    const d = new Date(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()),
    );
    d.setUTCDate(d.getUTCDate() - n);
    return d;
  }

  private pedigreeSelect() {
    return {
      id: true,
      name: true,
      tagNumber: true,
      gender: true,
      farm: { select: { name: true } },
    } satisfies Prisma.CattleSelect;
  }

  private pedigreeNode(c: {
    id: string;
    name: string | null;
    tagNumber: string;
    gender: string;
    farm?: { name: string } | null;
  }) {
    return {
      id: c.id,
      name: c.name,
      tag: c.tagNumber,
      gender: c.gender,
      farm_name: c.farm?.name ?? null,
    };
  }

  private async getAncestors(
    cattleId: string,
    depth = 5,
    visited = new Set<string>(),
  ): Promise<{
    id: string;
    name: string | null;
    tag: string;
    gender: string;
    farm_name: string | null;
    dam: unknown | null;
    sire: unknown | null;
  } | null> {
    if (depth < 1 || visited.has(cattleId)) return null;
    visited.add(cattleId);

    const cattle = await this.prisma.cattle.findUnique({
      where: { id: cattleId },
      select: {
        id: true,
        name: true,
        tagNumber: true,
        gender: true,
        motherId: true,
        fatherId: true,
        farm: { select: { name: true } },
      },
    });
    if (!cattle) return null;

    const dam = cattle.motherId
      ? await this.getAncestors(cattle.motherId, depth - 1, new Set(visited))
      : null;
    const sire = cattle.fatherId
      ? await this.getAncestors(cattle.fatherId, depth - 1, new Set(visited))
      : null;

    return {
      id: cattle.id,
      name: cattle.name,
      tag: cattle.tagNumber,
      gender: cattle.gender,
      farm_name: cattle.farm?.name ?? null,
      dam: dam ?? null,
      sire: sire ?? null,
    };
  }

  private roundAll<T extends Record<string, number>>(obj: T): T {
    const out = {} as T;
    for (const key of Object.keys(obj) as (keyof T)[]) {
      out[key] = this.round(obj[key]) as T[keyof T];
    }
    return out;
  }

  private round(value: number) {
    return Math.round(value * 100) / 100;
  }

  private async getCattleOrThrow<T extends Prisma.CattleInclude | undefined>(
    farmId: string,
    id: string,
    include?: T,
  ) {
    // No `isActive` filter (RAKHAL-310): detail-page tabs (Overview, Finance)
    // must still open for an archived/sold animal.
    const cattle = await this.prisma.cattle.findFirst({
      where: { id, farmId },
      include,
    });
    if (!cattle) {
      this.log.warn('Cattle not found', { cattleId: id, farmId });
      throw new NotFoundException('Cattle not found');
    }
    return cattle;
  }
}
