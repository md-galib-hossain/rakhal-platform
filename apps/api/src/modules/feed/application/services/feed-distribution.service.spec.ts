import { NotFoundException } from '@nestjs/common';
import { FeedDistributionService } from './feed-distribution.service';

describe('FeedDistributionService.getIntakeTrend', () => {
  const farmId = 'farm-1';
  const cattleId = 'cow-1';
  const today = new Date('2026-12-01T00:00:00.000Z');

  function makeService(opts: {
    cattle?: { id: string } | null;
    gridItems?: Array<{
      offeredKg: number;
      refusalKg: number | null;
      dmPct: number | null;
      distribution: { distributedAt: Date };
    }>;
    legacyDistributions?: Array<{
      distributedAt: Date;
      items: Array<{
        actualKg: number;
        refusalKg: number | null;
        dmPct: number | null;
      }>;
    }>;
    calcResult?: { requirements: { dm_kg: number } } | Error;
  }) {
    const prisma = {
      cattle: {
        findFirst: jest.fn().mockResolvedValue(opts.cattle ?? null),
      },
      feedDistributionCattleItem: {
        findMany: jest.fn().mockResolvedValue(opts.gridItems ?? []),
      },
      feedDistribution: {
        findMany: jest.fn().mockResolvedValue(opts.legacyDistributions ?? []),
      },
    };
    const clock = {
      todayStart: jest.fn().mockResolvedValue(today),
    };
    const feedRequirements = {
      calc:
        opts.calcResult instanceof Error
          ? jest.fn().mockRejectedValue(opts.calcResult)
          : jest
              .fn()
              .mockResolvedValue(
                opts.calcResult ?? { requirements: { dm_kg: 12.345 } },
              ),
    };
    const logger = { setContext: jest.fn().mockReturnThis() };

    const service = new FeedDistributionService(
      prisma as never,
      logger as never,
      {} as never,
      {} as never,
      feedRequirements as never,
      {} as never,
      {} as never,
      clock as never,
    );
    return { service, prisma };
  }

  it('throws NotFoundException when cattle is not in farm', async () => {
    const { service } = makeService({ cattle: null });
    await expect(service.getIntakeTrend(farmId, cattleId)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('returns 7 days oldest-to-today with null for unlogged days and sums logged days', async () => {
    const { service, prisma } = makeService({
      cattle: { id: cattleId },
      gridItems: [
        {
          offeredKg: 10,
          refusalKg: 1.5,
          dmPct: 40,
          distribution: { distributedAt: new Date('2026-11-29T00:00:00.000Z') },
        },
        {
          offeredKg: 5,
          refusalKg: null,
          dmPct: 88,
          distribution: { distributedAt: new Date('2026-11-29T00:00:00.000Z') },
        },
        {
          offeredKg: 4,
          refusalKg: 6, // clamps net to 0
          dmPct: 50,
          distribution: { distributedAt: new Date('2026-12-01T00:00:00.000Z') },
        },
      ],
      legacyDistributions: [
        {
          distributedAt: new Date('2026-11-25T00:00:00.000Z'),
          items: [{ actualKg: 8, refusalKg: 0.5, dmPct: null }],
        },
      ],
    });

    const res = await service.getIntakeTrend(farmId, cattleId);

    expect(res.cattle_id).toBe(cattleId);
    expect(res.days).toBe(7);
    expect(res.expected_dm_kg).toBe(12.35);
    expect(res.points).toHaveLength(7);
    expect(res.points.map((p) => p.date)).toEqual([
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);

    // 2026-11-25: legacy individual with null dmPct -> is_logged true, actual_dm_kg 0
    expect(res.points[0]).toEqual({
      date: '2026-11-25',
      offered_kg: 8,
      refusal_kg: 0.5,
      net_as_fed_kg: 7.5,
      actual_dm_kg: 0,
      is_logged: true,
    });

    // 2026-11-26: unlogged -> all intake fields null, never 0
    expect(res.points[1]).toEqual({
      date: '2026-11-26',
      offered_kg: null,
      refusal_kg: null,
      net_as_fed_kg: null,
      actual_dm_kg: null,
      is_logged: false,
    });

    // 2026-11-29: (10 - 1.5)*0.4 + 5*0.88 = 3.4 + 4.4 = 7.8
    expect(res.points[4]).toEqual({
      date: '2026-11-29',
      offered_kg: 15,
      refusal_kg: 1.5,
      net_as_fed_kg: 13.5,
      actual_dm_kg: 7.8,
      is_logged: true,
    });

    // 2026-12-01: refusal > offered clamps net_as_fed_kg & actual_dm_kg to 0
    expect(res.points[6]).toEqual({
      date: '2026-12-01',
      offered_kg: 4,
      refusal_kg: 6,
      net_as_fed_kg: 0,
      actual_dm_kg: 0,
      is_logged: true,
    });

    const calls = prisma.feedDistributionCattleItem.findMany.mock
      .calls as unknown[][];
    const callArg = calls[0]?.[0] as {
      where: {
        cattleId: string;
        voidedAt: null;
        distribution: {
          farmId: string;
          voidedAt: null;
          distributedAt: { gte: Date; lt: Date };
        };
      };
    };
    expect(callArg.where).toMatchObject({
      cattleId,
      voidedAt: null,
      distribution: {
        farmId,
        voidedAt: null,
        distributedAt: {
          gte: new Date('2026-11-25T00:00:00.000Z'),
          lt: new Date('2026-12-02T00:00:00.000Z'),
        },
      },
    });
  });

  it('returns expected_dm_kg: null when requirements calculation fails', async () => {
    const { service } = makeService({
      cattle: { id: cattleId },
      calcResult: new NotFoundException('Inactive'),
    });

    const res = await service.getIntakeTrend(farmId, cattleId, 3);
    expect(res.days).toBe(3);
    expect(res.expected_dm_kg).toBeNull();
    expect(res.points).toHaveLength(3);
  });
});
