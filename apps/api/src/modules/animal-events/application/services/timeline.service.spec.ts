import { EventRegistry } from '../../domain/event-registry';
import { TimelineService } from './timeline.service';

describe('TimelineService.listFarm', () => {
  const emptyList = jest.fn().mockResolvedValue([]);
  const prisma = {
    $queryRaw: jest.fn(),
    animalEvent: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
    heatEvent: { findMany: emptyList },
    breedingEvent: { findMany: emptyList },
    pregnancyDiagnosis: { findMany: emptyList },
    calvingEvent: { findMany: emptyList },
    abortionEvent: { findMany: emptyList },
    dryPeriod: { findMany: emptyList },
    weightRecord: { findMany: emptyList },
    calfWeightRecord: { findMany: emptyList },
    bodyConditionScore: { findMany: emptyList },
    treatmentLog: { findMany: emptyList },
    cattleDisposition: { findMany: emptyList },
    mortalityRecord: { findMany: emptyList },
    calfWeaningRecord: { findMany: emptyList },
  };
  const service = new TimelineService(
    prisma as never,
    EventRegistry.withCatalogue(),
  );

  beforeEach(() => jest.clearAllMocks());

  it('returns empty page when no events match', async () => {
    prisma.$queryRaw.mockResolvedValue([]);
    const res = await service.listFarm('farm-1', { limit: 30 });
    expect(res).toEqual({
      items: [],
      meta: {
        count: 0,
        limit: 30,
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: null,
        endCursor: null,
      },
    });
    expect(prisma.animalEvent.findMany).not.toHaveBeenCalled();
  });

  it('formats cattle, group, payload, createdBy and pagination meta without N+1', async () => {
    const t1 = new Date('2026-10-02T10:00:00.000Z');
    const t2 = new Date('2026-10-01T10:00:00.000Z');
    prisma.$queryRaw.mockResolvedValue([{ id: 'ae-1' }, { id: 'ae-2' }]);
    prisma.animalEvent.findMany.mockResolvedValue([
      {
        id: 'ae-2',
        cattleId: 'cow-2',
        type: 'HOOF_TRIM',
        eventAt: t2,
        provenance: 'RECORDED',
        status: 'ACTIVE',
        data: { notes: 'front' },
        notes: 'trimmed',
        batchId: 'batch-1',
        customTypeId: null,
        voidedAt: null,
        recordedById: 'user-1',
        cattle: {
          id: 'cow-2',
          tagNumber: 'C-002',
          name: 'Lali',
          shed: { name: 'Shed A' },
        },
      },
      {
        id: 'ae-1',
        cattleId: 'cow-1',
        type: 'MOVE',
        eventAt: t1,
        provenance: 'RECORDED',
        status: 'ACTIVE',
        data: { shedId: 'shed-2', shedName: 'Shed B' },
        notes: null,
        batchId: null,
        customTypeId: null,
        voidedAt: null,
        recordedById: 'user-1',
        cattle: {
          id: 'cow-1',
          tagNumber: 'C-001',
          name: null,
          shed: null,
        },
      },
    ]);
    prisma.user.findMany.mockResolvedValue([{ id: 'user-1', name: 'Owner' }]);

    const res = await service.listFarm('farm-1', { limit: 1 });

    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(res.meta.hasNextPage).toBe(true);
    expect(res.meta.endCursor).toEqual(expect.any(String));
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      id: 'ae-1',
      type: 'MOVE',
      group: 'MOVEMENT',
      cattle: { id: 'cow-1', tagNumber: 'C-001', name: null, shedName: null },
      payload: { shedId: 'shed-2', shedName: 'Shed B' },
      createdBy: { id: 'user-1', name: 'Owner' },
    });
  });
});
