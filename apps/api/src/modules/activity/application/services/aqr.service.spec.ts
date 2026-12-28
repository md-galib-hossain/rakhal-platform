import { NotFoundException } from '@nestjs/common';
import { AqrService } from './aqr.service';

describe('AqrService (ADR-009: logs events, never adds points)', () => {
  const setup = () => {
    const prisma = {
      cattle: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ name: 'Bessie', tagNumber: 'T-001' }),
        update: jest.fn(),
      },
      activityLog: { findFirst: jest.fn() },
    };
    const record = jest.fn<
      Promise<{ id: string }>,
      [Record<string, unknown>]
    >();
    record.mockResolvedValue({ id: 'l1' });
    const activityLog = { record };
    const ratings = { refreshAnimals: jest.fn().mockResolvedValue(undefined) };
    const service = new AqrService(
      prisma as never,
      activityLog as never,
      ratings as never,
    );
    return { prisma, activityLog, ratings, service };
  };

  it('logs the event without a score and re-rates the animal', async () => {
    const { service, prisma, activityLog, ratings } = setup();
    await service.applyEvent('f1', 'c1', 'sickness_reported');
    const entry = activityLog.record.mock.calls[0][0];
    expect(entry).toMatchObject({
      eventTitle: 'Animal Sickness Reported',
      relatedCattleId: 'c1',
    });
    expect(entry).not.toHaveProperty('aqrImpact');
    expect(prisma.cattle.update).not.toHaveBeenCalled();
    expect(ratings.refreshAnimals).toHaveBeenCalledWith('f1', ['c1']);
  });

  it('a medicine dose, a registration and a batched call do not re-rate', async () => {
    const { service, ratings } = setup();
    await service.applyEvent('f1', 'c1', 'treatment_completed');
    await service.applyEvent('f1', 'c1', 'animal_registered');
    await service.applyEvent('f1', 'c1', 'sickness_reported', {
      refresh: false,
    });
    expect(ratings.refreshAnimals).not.toHaveBeenCalled();
  });

  it('a reversal is logged and re-rates', async () => {
    const { service, prisma, activityLog, ratings } = setup();
    prisma.activityLog.findFirst.mockResolvedValue({
      module: 'BREEDING',
      eventTitle: 'Pregnancy Confirmed',
    });
    await service.reverseEvent('f1', 'c1', 'log-1');
    expect(activityLog.record.mock.calls[0][0].eventTitle).toBe(
      'Reversal: Pregnancy Confirmed',
    );
    expect(ratings.refreshAnimals).toHaveBeenCalledWith('f1', ['c1']);
  });

  it('404s for an unknown entry or an animal of another farm', async () => {
    const { service, prisma } = setup();
    prisma.activityLog.findFirst.mockResolvedValue(null);
    await expect(service.reverseEvent('f1', 'c1', 'x')).rejects.toThrow(
      NotFoundException,
    );
    prisma.cattle.findFirst.mockResolvedValue(null);
    await expect(service.applyEvent('f1', 'c1', 'recovered')).rejects.toThrow(
      NotFoundException,
    );
  });
});
