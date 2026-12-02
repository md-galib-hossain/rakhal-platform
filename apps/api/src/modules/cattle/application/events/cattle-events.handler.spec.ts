import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CattleDispositionType } from '@prisma/client';
import { CattleEventHandler } from './cattle-events.handler';

describe('CattleEventHandler', () => {
  const weights = { recordWeight: jest.fn() };
  const bcs = { recordBcs: jest.fn() };
  const cattle = { recordDisposition: jest.fn() };
  const prisma = {
    shed: { findFirst: jest.fn() },
    cattle: { findUnique: jest.fn(), update: jest.fn() },
  };
  const registry = { register: jest.fn() };

  const handler = new CattleEventHandler(
    weights as never,
    bcs as never,
    cattle as never,
    prisma as never,
    registry as never,
  );

  const input = (payload: Record<string, unknown> = {}, notes?: string) =>
    ({
      farmId: 'farm-1',
      userId: 'user-1',
      cattleId: 'cow-1',
      eventAt: new Date('2026-10-01T00:00:00Z'),
      provenance: 'RECORDED',
      notes,
      payload,
    }) as never;

  beforeEach(() => jest.clearAllMocks());

  it('registers all 6 cattle event types on module init', () => {
    handler.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(
      ['WEIGHT', 'BCS', 'MOVE', 'SOLD', 'DIED', 'CULLED'],
      handler,
    );
  });

  it('MOVE updates cattle.shedId and returns shed headerData', async () => {
    prisma.shed.findFirst.mockResolvedValue({ id: 'shed-2', name: 'Shed B' });
    prisma.cattle.findUnique.mockResolvedValue({ shedId: 'shed-1' });
    prisma.cattle.update.mockResolvedValue({ id: 'cow-1', shedId: 'shed-2' });

    const res = await handler.handle('MOVE', input({ toShedId: 'shed-2' }));

    expect(prisma.shed.findFirst).toHaveBeenCalledWith({
      where: { id: 'shed-2', farmId: 'farm-1', deletedAt: null },
      select: { id: true, name: true },
    });
    expect(prisma.cattle.update).toHaveBeenCalledWith({
      where: { id: 'cow-1' },
      data: { shedId: 'shed-2' },
    });
    expect(res).toEqual({
      detail: null,
      headerData: {
        shedId: 'shed-2',
        shedName: 'Shed B',
        fromShedId: 'shed-1',
      },
    });
  });

  it('MOVE rejects missing shedId/toShedId with 422', async () => {
    await expect(handler.handle('MOVE', input({}))).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(prisma.cattle.update).not.toHaveBeenCalled();
  });

  it('MOVE rejects unknown shedId with 404', async () => {
    prisma.shed.findFirst.mockResolvedValue(null);
    await expect(
      handler.handle('MOVE', input({ shedId: 'shed-missing' })),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.cattle.update).not.toHaveBeenCalled();
  });

  it.each([
    ['SOLD', CattleDispositionType.SALE],
    ['DIED', CattleDispositionType.DEATH],
    ['CULLED', CattleDispositionType.CULL],
  ] as const)(
    '%s delegates to CattleService.recordDisposition with %s',
    async (eventType, disposeType) => {
      cattle.recordDisposition.mockResolvedValue({
        id: 'disp-1',
        type: disposeType,
      });
      const res = await handler.handle(
        eventType,
        input({ reason: 'Test reason', price: 50000 }),
      );
      expect(cattle.recordDisposition).toHaveBeenCalledWith(
        'farm-1',
        'user-1',
        'cow-1',
        {
          type: disposeType,
          date: new Date('2026-10-01T00:00:00.000Z'),
          reason: 'Test reason',
          price: 50000,
        },
      );
      expect(res).toEqual({ detail: { id: 'disp-1', type: disposeType } });
    },
  );
});
