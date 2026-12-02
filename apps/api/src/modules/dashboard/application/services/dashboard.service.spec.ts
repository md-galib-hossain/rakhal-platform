import {
  HealthCaseStatus,
  HerdStatus,
  ReproductionState,
} from '@prisma/client';
import { DashboardService } from './dashboard.service';

/**
 * Dashboard `herdStatus()` — real `categoryBreakdown` partition (the 5
 * mutually-exclusive `AnimalCategory` counts must sum to `totalActive`,
 * unlike the old overlapping `productionBreakdown`) + the `sick`/
 * `inTreatment` split (previously both fields silently reused the same
 * combined `activeCases` number — see `deriveHealthStatus()`,
 * `src/modules/cattle/domain/health-status.ts`, for the precedence this
 * mirrors: any open case whose status has moved past `ACTIVE` is
 * in-treatment, a still-`ACTIVE` case is sick).
 */
describe('DashboardService — herdStatus', () => {
  // Prisma `where` fragment shape helpers, mirroring
  // `buildAnimalCategoryWhere()` (`src/modules/cattle/domain/animal-category.ts`)
  // closely enough to route the mock without re-implementing its full logic.
  type WhereInput = Record<string, unknown>;

  const isAndArray = (where: WhereInput): WhereInput[] | null =>
    Array.isArray(where.AND) ? (where.AND as WhereInput[]) : null;

  const hasGender = (and: WhereInput[], gender: string): boolean =>
    and.some((c) => c.gender === gender);

  const CATEGORY_COUNTS = {
    CALF: 2,
    HEIFER: 3,
    COW: 4,
    BULL: 1,
    STEER: 1,
  };
  const TOTAL_ACTIVE = Object.values(CATEGORY_COUNTS).reduce(
    (a, b) => a + b,
    0,
  ); // 11

  let prisma: {
    cattle: { count: jest.Mock; findMany: jest.Mock; groupBy: jest.Mock };
    reproductionProfile: { groupBy: jest.Mock };
    healthCase: { groupBy: jest.Mock };
    safetyWithdrawal: { count: jest.Mock };
    breedingEvent: { findMany: jest.Mock };
  };
  let logger: { setContext: jest.Mock };
  let farmSettings: { getEffective: jest.Mock };
  let eligibility: { fatteningCattleIds: jest.Mock };
  let healthCaseRows: Array<{
    status: HealthCaseStatus;
    _count: { _all: number };
  }>;

  beforeEach(() => {
    healthCaseRows = [];

    prisma = {
      cattle: {
        count: jest.fn((args: { where: WhereInput }) => {
          const { where } = args;
          if (
            where.herdStatus === 'ACTIVE' &&
            where.deletedAt === null &&
            !where.productionStatus &&
            !where.AND &&
            !where.dateOfBirth
          ) {
            return Promise.resolve(TOTAL_ACTIVE);
          }
          if (where.productionStatus === 'MILKING') return Promise.resolve(5);
          if (where.productionStatus === 'DRY') return Promise.resolve(3);

          // CALF: no AND wrapper, just a bare dateOfBirth.gte fragment.
          if (!where.AND && where.dateOfBirth) {
            return Promise.resolve(CATEGORY_COUNTS.CALF);
          }

          const and = isAndArray(where);
          if (and) {
            if (hasGender(and, 'FEMALE')) {
              // Two fragments in `and` carry an `OR` array — `notCalfByAge`
              // (dateOfBirth-based) and HEIFER's own reproductionProfile
              // fragment; disambiguate by the key each OR branch checks.
              const heiferOr = and.find(
                (c) =>
                  Array.isArray(c.OR) &&
                  (c.OR as WhereInput[]).some(
                    (o) => 'reproductionProfile' in o,
                  ),
              ) as { OR?: WhereInput[] } | undefined;
              const isHeifer = heiferOr?.OR?.some(
                (o) => o.reproductionProfile === null,
              );
              return Promise.resolve(
                isHeifer ? CATEGORY_COUNTS.HEIFER : CATEGORY_COUNTS.COW,
              );
            }
            if (hasGender(and, 'MALE'))
              return Promise.resolve(CATEGORY_COUNTS.BULL);
            if (hasGender(and, 'CASTRATED_MALE'))
              return Promise.resolve(CATEGORY_COUNTS.STEER);
          }
          return Promise.resolve(0);
        }),
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      reproductionProfile: { groupBy: jest.fn().mockResolvedValue([]) },
      healthCase: {
        groupBy: jest.fn(() => Promise.resolve(healthCaseRows)),
      },
      safetyWithdrawal: { count: jest.fn().mockResolvedValue(0) },
      breedingEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };
    logger = { setContext: jest.fn().mockReturnThis() };
    farmSettings = {
      getEffective: jest.fn().mockResolvedValue({
        lactationFreshDays: 21,
        lactationEarlyDays: 100,
        lactationMidDays: 200,
        reproRepeatBreederThreshold: 3,
      }),
    };
    eligibility = {
      fatteningCattleIds: jest.fn().mockResolvedValue([]),
    };
  });

  let cache: { getOrSet: jest.Mock };

  beforeEach(() => {
    cache = {
      getOrSet: jest.fn((_key: string, _ttl: number, factory: () => unknown) =>
        factory(),
      ),
    };
  });

  const make = (overrides?: {
    milk?: unknown;
    balance?: unknown;
    health?: unknown;
    feedDistribution?: unknown;
    eligibility?: unknown;
    cache?: unknown;
  }) =>
    new DashboardService(
      prisma as never,
      (overrides?.balance ?? {}) as never, // BalanceService
      (overrides?.milk ?? {}) as never, // MilkService
      (overrides?.health ?? {}) as never, // HealthService
      farmSettings as never,
      (overrides?.feedDistribution ?? {}) as never, // FeedDistributionService
      (overrides?.eligibility ?? eligibility) as never, // EligibilityService
      (overrides?.cache ?? cache) as never,
      logger as never,
    );

  it('categoryBreakdown sums exactly to totalActive for a known category mix', async () => {
    const service = make();
    const result = await service.herdStatus('farm-1');

    expect(result.totalActive).toBe(TOTAL_ACTIVE);
    expect(result.categoryBreakdown).toEqual({
      calf: CATEGORY_COUNTS.CALF,
      heifer: CATEGORY_COUNTS.HEIFER,
      cow: CATEGORY_COUNTS.COW,
      bull: CATEGORY_COUNTS.BULL,
      steer: CATEGORY_COUNTS.STEER,
    });
    const sum = Object.values(result.categoryBreakdown).reduce(
      (a, b) => a + b,
      0,
    );
    expect(sum).toBe(result.totalActive);
  });

  it('no longer returns a `growing` field on productionBreakdown', async () => {
    const service = make();
    const result = await service.herdStatus('farm-1');
    expect(result.productionBreakdown).not.toHaveProperty('growing');
    expect(result.productionBreakdown).toHaveProperty('fresh');
  });

  it('sick counts only still-ACTIVE cases; inTreatment counts open-but-not-ACTIVE cases', async () => {
    healthCaseRows = [
      { status: HealthCaseStatus.ACTIVE, _count: { _all: 4 } },
      { status: HealthCaseStatus.IMPROVING, _count: { _all: 2 } },
      { status: HealthCaseStatus.STABLE, _count: { _all: 1 } },
    ];

    const service = make();
    const result = await service.herdStatus('farm-1');

    expect(result.healthBreakdown.sick).toBe(4);
    expect(result.healthBreakdown.inTreatment).toBe(3);
    expect(result.healthBreakdown.sick).not.toBe(
      result.healthBreakdown.inTreatment,
    );
  });

  it('sick/inTreatment both read 0 when there are no open health cases', async () => {
    healthCaseRows = [];
    const service = make();
    const result = await service.herdStatus('farm-1');
    expect(result.healthBreakdown.sick).toBe(0);
    expect(result.healthBreakdown.inTreatment).toBe(0);
    expect(result.healthBreakdown.healthy).toBe(TOTAL_ACTIVE);
  });

  it('disposedBreakdown aggregates SOLD, CULLED, and DECEASED counts', async () => {
    prisma.cattle.groupBy.mockResolvedValue([
      { herdStatus: HerdStatus.SOLD, _count: { _all: 3 } },
      { herdStatus: HerdStatus.CULLED, _count: { _all: 1 } },
      { herdStatus: HerdStatus.DECEASED, _count: { _all: 2 } },
    ]);

    const service = make();
    const result = await service.herdStatus('farm-1');

    expect(result.disposedBreakdown).toEqual({
      total: 6,
      sold: 3,
      culled: 1,
      deceased: 2,
    });
  });

  it('fatteningCount returns 0 when eligibility has no fattening ids and counts active cattle otherwise', async () => {
    const service = make();
    const emptyResult = await service.herdStatus('farm-1');
    expect(emptyResult.fatteningCount).toBe(0);

    eligibility.fatteningCattleIds.mockResolvedValue(['c-1', 'c-2', 'c-sold']);
    const baseCountImpl = prisma.cattle.count.getMockImplementation();
    prisma.cattle.count.mockImplementation((args: { where: WhereInput }) => {
      if (
        args.where.herdStatus === 'ACTIVE' &&
        args.where.deletedAt === null &&
        typeof args.where.id === 'object'
      ) {
        return Promise.resolve(2);
      }
      return (
        baseCountImpl ? baseCountImpl(args) : Promise.resolve(0)
      ) as Promise<number>;
    });

    const nonEmptyResult = await service.herdStatus('farm-1');
    expect(nonEmptyResult.fatteningCount).toBe(2);
  });

  it('repeatBreederCount counts active non-pregnant females meeting repeatBreederThreshold since last calving', async () => {
    const calvedJan = new Date('2026-01-10T00:00:00.000Z');
    // Return empty for calf query, female rows for femaleCattle query
    prisma.cattle.findMany.mockImplementation((args: { where: WhereInput }) => {
      if (args.where.gender === 'FEMALE') {
        return Promise.resolve([
          // c-repeat-heifer: never calved, OPEN, 3 breedings -> repeat breeder
          {
            id: 'c-repeat-heifer',
            dateOfBirth: new Date('2024-01-01T00:00:00.000Z'),
            reproductionProfile: {
              totalCalvings: 0,
              reproductiveStatus: ReproductionState.OPEN,
              lastCalvingDate: null,
            },
            lactations: [],
            dryPeriods: [],
          },
          // c-repeat-cow: calved Jan 10, 2 breedings before Jan 10 (ignored) + 3 after -> repeat breeder
          {
            id: 'c-repeat-cow',
            dateOfBirth: new Date('2021-01-01T00:00:00.000Z'),
            reproductionProfile: {
              totalCalvings: 1,
              reproductiveStatus: ReproductionState.BRED_AWAITING_CONFIRMATION,
              lastCalvingDate: calvedJan,
            },
            lactations: [],
            dryPeriods: [],
          },
          // c-below-threshold: calved Jan 10, 2 breedings before + 2 after -> NOT repeat breeder
          {
            id: 'c-below-threshold',
            dateOfBirth: new Date('2021-01-01T00:00:00.000Z'),
            reproductionProfile: {
              totalCalvings: 1,
              reproductiveStatus: ReproductionState.OPEN,
              lastCalvingDate: calvedJan,
            },
            lactations: [],
            dryPeriods: [],
          },
          // c-pregnant: PREGNANT -> excluded even with 4 breedings
          {
            id: 'c-pregnant',
            dateOfBirth: new Date('2021-01-01T00:00:00.000Z'),
            reproductionProfile: {
              totalCalvings: 1,
              reproductiveStatus: ReproductionState.PREGNANT,
              lastCalvingDate: calvedJan,
            },
            lactations: [],
            dryPeriods: [],
          },
        ]);
      }
      return Promise.resolve([]);
    });

    prisma.breedingEvent.findMany.mockResolvedValue([
      {
        cattleId: 'c-repeat-heifer',
        breedingDate: new Date('2026-02-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-repeat-heifer',
        breedingDate: new Date('2026-03-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-repeat-heifer',
        breedingDate: new Date('2026-04-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-repeat-cow',
        breedingDate: new Date('2025-11-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-repeat-cow',
        breedingDate: new Date('2026-01-10T00:00:00.000Z'), // equal to lastCalvingDate -> not >
      },
      {
        cattleId: 'c-repeat-cow',
        breedingDate: new Date('2026-02-15T00:00:00.000Z'),
      },
      {
        cattleId: 'c-repeat-cow',
        breedingDate: new Date('2026-03-15T00:00:00.000Z'),
      },
      {
        cattleId: 'c-repeat-cow',
        breedingDate: new Date('2026-04-15T00:00:00.000Z'),
      },
      {
        cattleId: 'c-below-threshold',
        breedingDate: new Date('2025-12-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-below-threshold',
        breedingDate: new Date('2026-02-20T00:00:00.000Z'),
      },
      {
        cattleId: 'c-below-threshold',
        breedingDate: new Date('2026-03-20T00:00:00.000Z'),
      },
      {
        cattleId: 'c-pregnant',
        breedingDate: new Date('2026-02-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-pregnant',
        breedingDate: new Date('2026-03-01T00:00:00.000Z'),
      },
      {
        cattleId: 'c-pregnant',
        breedingDate: new Date('2026-04-01T00:00:00.000Z'),
      },
    ]);

    const service = make();
    const result = await service.herdStatus('farm-1');
    expect(result.repeatBreederCount).toBe(2);
  });
});

/**
 * `priorities()` — grouped rows carry the underlying cattle list (not just a
 * count) so the frontend can expand a row like "5 cow(s) overdue for
 * treatment dose" into its 5 individual cows. Only the two groupable
 * categories (overdue doses, pending milk log) are covered here; the other
 * three priority types are single-entity `findFirst` alerts, unaffected by
 * this change.
 */
describe('DashboardService — priorities (grouped cattle rows)', () => {
  const cow = (id: string, name: string | null, tag: string) => ({
    cattle: { id, name, tagNumber: tag },
  });

  let prisma: {
    healthTask: { findMany: jest.Mock };
    pregnancy: { findFirst: jest.Mock };
    medicine: { findFirst: jest.Mock; fields: { lowStockThreshold: string } };
    receivable: { findFirst: jest.Mock };
    paymentAllocation: { aggregate: jest.Mock };
    task: { count: jest.Mock };
    cattle: { findMany: jest.Mock };
    milkLogEntry: { findMany: jest.Mock };
  };
  let logger: { setContext: jest.Mock };

  beforeEach(() => {
    prisma = {
      healthTask: { findMany: jest.fn().mockResolvedValue([]) },
      pregnancy: { findFirst: jest.fn().mockResolvedValue(null) },
      medicine: {
        findFirst: jest.fn().mockResolvedValue(null),
        fields: { lowStockThreshold: 'lowStockThreshold' },
      },
      // RAKHAL-354: V1 `FinanceReceivable` dropped — `priorities()` checks
      // only the V2 `Receivable` model for an overdue candidate now.
      receivable: { findFirst: jest.fn().mockResolvedValue(null) },
      paymentAllocation: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
      },
      task: { count: jest.fn().mockResolvedValue(0) },
      cattle: { findMany: jest.fn().mockResolvedValue([]) },
      milkLogEntry: { findMany: jest.fn().mockResolvedValue([]) },
    };
    logger = { setContext: jest.fn().mockReturnThis() };
  });

  const make = () =>
    new DashboardService(
      prisma as never,
      {} as never, // BalanceService — unused by priorities()
      {} as never, // MilkService — unused by priorities()
      {} as never, // HealthService — unused by priorities()
      {} as never, // FarmSettingsService — unused by priorities()
      {} as never, // FeedDistributionService — unused by priorities()
      {} as never, // EligibilityService — unused by priorities()
      {
        getOrSet: jest.fn((_k: string, _ttl: number, fn: () => unknown) =>
          fn(),
        ),
      } as never,
      logger as never,
    );

  it('omits the overdue-dose and pending-milk rows entirely when there are none', async () => {
    const service = make();
    const result = await service.priorities('farm-1');
    expect(
      result.priorities.some((p) =>
        p.message.includes('overdue for treatment'),
      ),
    ).toBe(false);
    expect(
      result.priorities.some((p) => p.message.includes('Milk log pending')),
    ).toBe(false);
  });

  it('groups >1 overdue-dose cows into one row carrying the full cattle list', async () => {
    prisma.healthTask.findMany.mockResolvedValue([
      cow('c1', 'Bella', 'T1'),
      cow('c2', 'Rosie', 'T2'),
    ]);
    const service = make();
    const result = await service.priorities('farm-1');
    const row = result.priorities.find((p) => p.priority === 'critical');
    expect(row?.message).toBe('2 cow(s) overdue for treatment dose');
    expect(row?.count).toBe(2);
    expect(row?.truncated).toBe(false);
    expect(row?.cattle).toEqual([
      { id: 'c1', name: 'Bella', tag: 'T1' },
      { id: 'c2', name: 'Rosie', tag: 'T2' },
    ]);
  });

  it('caps overdue-dose cattle at 50 and marks the row truncated beyond that', async () => {
    const rows = Array.from({ length: 51 }, (_, i) =>
      cow(`c${i}`, `Cow ${i}`, `T${i}`),
    );
    prisma.healthTask.findMany.mockResolvedValue(rows);
    const service = make();
    const result = await service.priorities('farm-1');
    const row = result.priorities.find((p) => p.priority === 'critical');
    expect(row?.truncated).toBe(true);
    expect(row?.count).toBe(50);
    expect(row?.cattle).toHaveLength(50);
    expect(row?.message).toBe('50+ cow(s) overdue for treatment dose');
  });

  it('groups pending milk-log cows into one row carrying the not-yet-logged cattle', async () => {
    prisma.cattle.findMany.mockResolvedValue([
      { id: 'c1', name: 'Bella', tagNumber: 'T1' },
      { id: 'c2', name: 'Rosie', tagNumber: 'T2' },
      { id: 'c3', name: null, tagNumber: 'T3' },
    ]);
    prisma.milkLogEntry.findMany.mockResolvedValue([{ cattleId: 'c1' }]);
    const service = make();
    const result = await service.priorities('farm-1');
    const row = result.priorities.find((p) => p.priority === 'operational');
    expect(row?.message).toBe('Milk log pending — 2 cow(s) not yet logged');
    expect(row?.count).toBe(2);
    expect(row?.truncated).toBe(false);
    expect(row?.cattle).toEqual([
      { id: 'c2', name: 'Rosie', tag: 'T2' },
      { id: 'c3', name: null, tag: 'T3' },
    ]);
  });

  it('a single overdue-dose cow still returns a one-item cattle array (frontend hides the chevron itself)', async () => {
    prisma.healthTask.findMany.mockResolvedValue([cow('c1', 'Bella', 'T1')]);
    const service = make();
    const result = await service.priorities('farm-1');
    const row = result.priorities.find((p) => p.priority === 'critical');
    expect(row?.cattle).toHaveLength(1);
    expect(row?.message).toBe('1 cow(s) overdue for treatment dose');
  });

  describe('overviewBatch', () => {
    it('caches the combined result for 60 seconds with key dashboard:batch:{farmId}', async () => {
      const milkOverview = {
        today: { totalL: 120, sellableL: 110, withholdingL: 5, calfL: 5 },
        yesterday: { totalL: 100 },
        sameDayLastWeek: { totalL: 95 },
        sameDayLastYear: { totalL: 90 },
        sessionsStatus: {},
      };
      const milk = { overview: jest.fn().mockResolvedValue(milkOverview) };
      const health = {
        getHealthDashboard: jest.fn().mockResolvedValue({
          herdHealthScore: 92,
          sickBayCount: 1,
        }),
      };
      const feedDistribution = {
        getFarmFeedCostSummary: jest.fn().mockResolvedValue({
          days: 7,
          total_cost: 5000,
          cost_per_cow_per_day: 50,
          cost_per_litre: 12,
          headcount: 10,
        }),
      };
      const balance = {
        getRakhalBalance: jest
          .fn()
          .mockResolvedValue({ rakhalBalance: '50000' }),
      };

      const farmSettingsMock = {
        getEffective: jest.fn().mockResolvedValue({
          lactationFreshDays: 21,
          lactationEarlyDays: 100,
          lactationMidDays: 200,
          reproRepeatBreederThreshold: 3,
        }),
        financeRunwayThresholds: jest
          .fn()
          .mockResolvedValue({ warningDays: 30, criticalDays: 14 }),
        healthScoreWarningPct: jest.fn().mockResolvedValue(80),
      };

      // Prisma mocks for sub-calls inside overviewBatch
      (prisma.cattle as Record<string, unknown>).count = jest
        .fn()
        .mockResolvedValue(10);
      (prisma.cattle as Record<string, unknown>).groupBy = jest
        .fn()
        .mockResolvedValue([]);
      (prisma as Record<string, unknown>).breedingEvent = {
        findMany: jest.fn().mockResolvedValue([]),
      };
      (prisma as Record<string, unknown>).reproductionProfile = {
        groupBy: jest.fn().mockResolvedValue([]),
      };
      (prisma as Record<string, unknown>).safetyWithdrawal = {
        count: jest.fn().mockResolvedValue(0),
      };
      (prisma as Record<string, unknown>).healthCase = {
        groupBy: jest.fn().mockResolvedValue([]),
      };
      (prisma as Record<string, unknown>).milkLogEntry = {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { yieldL: 100 } }),
        groupBy: jest.fn().mockResolvedValue([]),
      };

      (prisma as Record<string, unknown>).pregnancy = {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      };
      (prisma as Record<string, unknown>).healthTask = {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      };
      (prisma as Record<string, unknown>).medicine = {
        fields: { lowStockThreshold: 'lowStockThreshold' },
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      };

      (prisma as Record<string, unknown>).feedItem = {
        findMany: jest.fn().mockResolvedValue([]),
      };
      (prisma as Record<string, unknown>).feedItemStockMovement = {
        groupBy: jest.fn().mockResolvedValue([]),
      };
      (prisma as Record<string, unknown>).task = {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      };

      (prisma as Record<string, unknown>).receivable = {
        findFirst: jest.fn().mockResolvedValue(null),
      };
      (prisma as Record<string, unknown>).journalEntry = {
        aggregate: jest
          .fn()
          .mockResolvedValue({ _sum: { debit: 0, credit: 0 } }),
        findMany: jest.fn().mockResolvedValue([]),
      };

      const customCache = {
        getOrSet: jest.fn(
          (_key: string, _ttl: number, factory: () => unknown) => factory(),
        ),
      };

      const service = new DashboardService(
        prisma as never,
        balance as never,
        milk as never,
        health as never,
        farmSettingsMock as never,
        feedDistribution as never,
        { fatteningCattleIds: jest.fn().mockResolvedValue([]) } as never,
        customCache as never,
        logger as never,
      );

      const result = await service.overviewBatch('farm-42');

      expect(customCache.getOrSet).toHaveBeenCalledWith(
        'dashboard:batch:farm-42',
        60,
        expect.any(Function),
      );

      // Verify all 10 composite keys are returned
      expect(result).toHaveProperty('priorities');
      expect(result).toHaveProperty('kpis');
      expect(result).toHaveProperty('herdStatus');
      expect(result).toHaveProperty('livestockState');
      expect(result).toHaveProperty('productionSummary');
      expect(result).toHaveProperty('calvingForecast');
      expect(result).toHaveProperty('feedStockAlerts');
      expect(result).toHaveProperty('upcomingTasks');
      expect(result).toHaveProperty('financialSnapshot');
      expect(result).toHaveProperty('feedCostSummary');

      // Shared milk.overview called ONCE:
      expect(milk.overview).toHaveBeenCalledTimes(1);
    });
  });

  describe('weather', () => {
    const originalFetch = global.fetch;
    let fetchMock: jest.Mock;
    let weatherCache: { get: jest.Mock; set: jest.Mock };

    beforeEach(() => {
      fetchMock = jest.fn();
      global.fetch = fetchMock as unknown as typeof fetch;
      weatherCache = {
        get: jest.fn().mockResolvedValue(undefined),
        set: jest.fn().mockResolvedValue(undefined),
      };
    });

    afterEach(() => {
      global.fetch = originalFetch;
    });

    const makeWeatherService = () =>
      new DashboardService(
        prisma as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        weatherCache as never,
        { setContext: jest.fn().mockReturnThis(), warn: jest.fn() } as never,
      );

    it('returns cached weather without calling fetch when cache hits', async () => {
      const cached = { tempC: 28.4, humidityPct: 65, weatherCode: 2 };
      weatherCache.get.mockResolvedValue(cached);

      const service = makeWeatherService();
      const result = await service.weather('farm-1');

      expect(result).toEqual(cached);
      expect(weatherCache.get).toHaveBeenCalledWith(
        'dashboard:weather:23.8103:90.4125',
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fetches Open-Meteo with Dhaka defaults and caches for 1800s', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 29.1,
            relative_humidity_2m: 71,
            weather_code: 1,
          },
        }),
      });

      const service = makeWeatherService();
      const result = await service.weather('farm-1');

      expect(result).toEqual({
        tempC: 29.1,
        humidityPct: 71,
        weatherCode: 1,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.open-meteo.com/v1/forecast?latitude=23.8103&longitude=90.4125&current=temperature_2m,relative_humidity_2m,weather_code&timezone=Asia%2FDhaka',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(weatherCache.set).toHaveBeenCalledWith(
        'dashboard:weather:23.8103:90.4125',
        { tempC: 29.1, humidityPct: 71, weatherCode: 1 },
        1800,
      );
    });

    it('uses custom lat and lon when provided', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 26.5,
            relative_humidity_2m: 80,
            weather_code: 61,
          },
        }),
      });

      const service = makeWeatherService();
      const result = await service.weather('farm-1', 22.3569, 91.7832);

      expect(result).toEqual({
        tempC: 26.5,
        humidityPct: 80,
        weatherCode: 61,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.open-meteo.com/v1/forecast?latitude=22.3569&longitude=91.7832&current=temperature_2m,relative_humidity_2m,weather_code&timezone=Asia%2FDhaka',
        expect.any(Object),
      );
      expect(weatherCache.set).toHaveBeenCalledWith(
        'dashboard:weather:22.3569:91.7832',
        { tempC: 26.5, humidityPct: 80, weatherCode: 61 },
        1800,
      );
    });

    it('degrades gracefully to nulls on network or non-ok errors without caching', async () => {
      fetchMock.mockRejectedValue(new Error('network timeout'));

      const service = makeWeatherService();
      const networkErrResult = await service.weather('farm-1');
      expect(networkErrResult).toEqual({
        tempC: null,
        humidityPct: null,
        weatherCode: null,
      });
      expect(weatherCache.set).not.toHaveBeenCalled();

      fetchMock.mockResolvedValue({ ok: false, status: 503 });
      const httpErrResult = await service.weather('farm-1');
      expect(httpErrResult).toEqual({
        tempC: null,
        humidityPct: null,
        weatherCode: null,
      });
      expect(weatherCache.set).not.toHaveBeenCalled();
    });
  });
});
