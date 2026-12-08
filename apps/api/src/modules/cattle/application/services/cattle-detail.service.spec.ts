import { BadRequestException } from '@nestjs/common';
import { CattleDetailService } from './cattle-detail.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';

describe('CattleDetailService - cattleFinance', () => {
  let service: CattleDetailService;
  let mockPrisma: any;
  let mockLogger: any;

  beforeEach(() => {
    mockPrisma = {
      cattle: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cow-1',
          farmId: 'farm-1',
          tagNumber: 'TAG-101',
        }),
      },
      saleLine: {
        findFirst: jest.fn().mockResolvedValue({
          unitPrice: 80,
        }),
      },
      milkDispatch: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      milkBuyer: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      animalSaleLine: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      expense: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      journalTransaction: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      feedDistributionCattleItem: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      milkLogEntry: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    mockLogger = {
      setContext: jest.fn().mockReturnThis(),
      warn: jest.fn(),
      info: jest.fn(),
      error: jest.fn(),
    };

    service = new CattleDetailService(mockPrisma, mockLogger);
  });

  it('populates milk_sales in income_breakdown and monthly_chart when milk is produced and sold (single-pass)', async () => {
    // Current period: 2026-10 (inside 6-month chart window 2026-05..2026-10)
    const testPeriod = '2026-10';

    // Single pass over [chartStart, end): 100L in 2026-10, 80L in 2026-09
    mockPrisma.milkLogEntry.findMany.mockResolvedValueOnce([
      { yieldL: 100, logDate: new Date('2026-10-15T06:00:00Z') },
      { yieldL: 80, logDate: new Date('2026-09-15T06:00:00Z') },
    ]);

    // Single pass feed cost: 2500 in October
    mockPrisma.feedDistributionCattleItem.findMany.mockResolvedValueOnce([
      {
        costTk: 2500,
        distribution: { distributedAt: new Date('2026-10-10T08:00:00Z') },
      },
    ]);

    const res = await service.cattleFinance('farm-1', 'cow-1', testPeriod);

    // 100L * 80 Tk = 8000 Tk milk income
    expect(res.income_breakdown.milk_sales).toBe(8000);
    expect(res.total_income).toBe(8000);
    expect(res.total_cost).toBe(2500);
    expect(res.net_profit).toBe(5500);

    // Single-pass: each table + effective milk rate queried once
    expect(mockPrisma.milkLogEntry.findMany).toHaveBeenCalledTimes(1);
    expect(
      mockPrisma.feedDistributionCattleItem.findMany,
    ).toHaveBeenCalledTimes(1);
    expect(mockPrisma.saleLine.findFirst).toHaveBeenCalledTimes(1);

    // Check monthly chart
    expect(res.monthly_chart).toHaveLength(6);
    const octData = res.monthly_chart.find((m) => m.month === '2026-10');
    expect(octData).toBeDefined();
    expect(octData!.income).toBe(8000); // 100L * 80
    expect(octData!.cost).toBe(2500); // 2500 feed

    const sepData = res.monthly_chart.find((m) => m.month === '2026-09');
    expect(sepData).toBeDefined();
    expect(sepData!.income).toBe(6400); // 80L * 80
  });

  it('supports from/to date range with inclusive end date and anchors monthly_chart to `to`', async () => {
    mockPrisma.milkLogEntry.findMany.mockResolvedValueOnce([
      { yieldL: 50, logDate: new Date('2026-07-31T06:00:00Z') }, // in chart, before `from`
      { yieldL: 100, logDate: new Date('2026-08-01T06:00:00Z') }, // on `from`
      { yieldL: 25, logDate: new Date('2026-10-15T06:00:00Z') }, // on `to`
    ]);

    const res = await service.cattleFinance('farm-1', 'cow-1', {
      from: '2026-08-01',
      to: '2026-10-15',
    });

    expect(res.period).toBe('2026-08-01..2026-10-15');
    expect(res.monthly_chart).toHaveLength(6);
    expect(res.monthly_chart[5].month).toBe('2026-10');
    // Only 125L (Aug 1 + Oct 15) in totals; Jul 31 is excluded from totals
    expect(res.income_breakdown.milk_sales).toBe(10000);
    // Jul 31 is still included in monthly_chart
    const julData = res.monthly_chart.find((m) => m.month === '2026-07');
    expect(julData!.income).toBe(4000);

    // Verify Prisma was queried with lt 2026-10-16T00:00:00Z (inclusive `to`)
    const milkCall = mockPrisma.milkLogEntry.findMany.mock.calls[0][0];
    expect(milkCall.where.logDate.gte).toEqual(
      new Date('2026-05-01T00:00:00.000Z'),
    );
    expect(milkCall.where.logDate.lt).toEqual(
      new Date('2026-10-16T00:00:00.000Z'),
    );
  });

  it('throws BadRequestException when from is after to', async () => {
    await expect(
      service.cattleFinance('farm-1', 'cow-1', {
        from: '2026-10-16',
        to: '2026-10-15',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('supports allTime=true with label "all_time" and start at 2000-01-01', async () => {
    const res = await service.cattleFinance('farm-1', 'cow-1', {
      allTime: true,
    });

    expect(res.period).toBe('all_time');
    expect(res.monthly_chart).toHaveLength(6);

    const milkCall = mockPrisma.milkLogEntry.findMany.mock.calls[0][0];
    expect(milkCall.where.logDate.gte).toEqual(new Date(Date.UTC(2000, 0, 1)));
  });

  it('supports query object with period for backwards compatibility', async () => {
    const res = await service.cattleFinance('farm-1', 'cow-1', {
      period: '2026-10',
    });

    expect(res.period).toBe('2026-10');
    expect(res.monthly_chart[5].month).toBe('2026-10');
  });

  it('excludes JournalTransaction-reversed expenses from totals and monthly_chart in single-pass mode', async () => {
    mockPrisma.expense.findMany
      // BREEDING
      .mockResolvedValueOnce([
        {
          id: 'exp-1',
          amount: 500,
          expenseDate: new Date('2026-10-05T00:00:00Z'),
        },
        {
          id: 'exp-2',
          amount: 300,
          expenseDate: new Date('2026-10-06T00:00:00Z'),
        },
      ])
      // HEALTH
      .mockResolvedValueOnce([]);

    mockPrisma.journalTransaction.findMany
      // original postings
      .mockResolvedValueOnce([{ id: 'jrn-1', sourceId: 'exp-1' }])
      // reversals pointing at jrn-1
      .mockResolvedValueOnce([{ reversalOfId: 'jrn-1' }]);

    const res = await service.cattleFinance('farm-1', 'cow-1', '2026-10');

    expect(res.expense_breakdown.breeding).toBe(300);
    expect(res.total_cost).toBe(300);
    const octData = res.monthly_chart.find((m) => m.month === '2026-10');
    expect(octData!.cost).toBe(300);
  });

  it('uses SQL aggregate for wide ranges (allTime) and resolves milk rate only once', async () => {
    mockPrisma.milkLogEntry.aggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { yieldL: 500 } });
    mockPrisma.feedDistributionCattleItem.aggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { costTk: 12000 } });

    const res = await service.cattleFinance('farm-1', 'cow-1', {
      allTime: true,
    });

    expect(res.period).toBe('all_time');
    expect(res.income_breakdown.milk_sales).toBe(40000); // 500 * 80
    expect(res.expense_breakdown.feed).toBe(12000);
    expect(mockPrisma.milkLogEntry.aggregate).toHaveBeenCalledTimes(1);
    expect(
      mockPrisma.feedDistributionCattleItem.aggregate,
    ).toHaveBeenCalledTimes(1);
    expect(mockPrisma.saleLine.findFirst).toHaveBeenCalledTimes(1);
  });
});
