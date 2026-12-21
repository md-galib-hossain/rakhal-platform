import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EquipmentService } from './equipment.service';

/**
 * Unit tests for the concurrency-safe `adjustStock` (T-20261208-galib-09): the
 * below-zero guard and the delta must be applied in ONE guarded `updateMany`
 * inside the transaction (never a read-then-absolute-write, which loses one of
 * two concurrent adjustments), and the audit movement's `balanceAfter` must
 * come from the row as the transaction actually left it.
 */
describe('EquipmentService.adjustStock', () => {
  const logger = { setContext: jest.fn(), info: jest.fn() };
  logger.setContext.mockReturnValue(logger);

  const make = () =>
    new EquipmentService({} as never, logger as never, {} as never);

  const row = (currentStock: number) =>
    ({
      id: 'eq-1',
      farmId: 'farm-1',
      name: 'Milk Can',
      currentStock,
      lowStockThreshold: 0,
      unit: null,
    }) as never;

  const makeTx = () => ({
    equipment: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    equipmentStockMovement: { create: jest.fn() },
  });

  it('applies the delta through one guarded updateMany and records balanceAfter from the row', async () => {
    const tx = makeTx();
    tx.equipment.findFirst.mockResolvedValue(row(10));
    tx.equipment.updateMany.mockResolvedValue({ count: 1 });
    tx.equipment.findUniqueOrThrow.mockResolvedValue(row(2));

    const result = await make().adjustStock(
      'farm-1',
      'u1',
      'eq-1',
      { adjustment: -8, reason: 'DISPOSED' } as never,
      tx as never,
    );

    expect(tx.equipment.updateMany).toHaveBeenCalledWith({
      where: { id: 'eq-1', farmId: 'farm-1', currentStock: { gte: 8 } },
      data: { currentStock: { increment: -8 } },
    });
    expect(tx.equipmentStockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        equipmentId: 'eq-1',
        farmId: 'farm-1',
        delta: -8,
        balanceAfter: 2,
      }) as unknown,
    });
    expect(result.currentStock).toBe(2);
  });

  it('rejects with "Stock cannot go below zero" and writes no movement when the guard trips', async () => {
    const tx = makeTx();
    tx.equipment.findFirst.mockResolvedValue(row(2));
    tx.equipment.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      make().adjustStock(
        'farm-1',
        'u1',
        'eq-1',
        { adjustment: -5, reason: 'DISPOSED' } as never,
        tx as never,
      ),
    ).rejects.toThrow(new BadRequestException('Stock cannot go below zero'));
    expect(tx.equipmentStockMovement.create).not.toHaveBeenCalled();
  });

  it('throws NotFound before any write when the item is missing (or outside the farm)', async () => {
    const tx = makeTx();
    tx.equipment.findFirst.mockResolvedValue(null);

    await expect(
      make().adjustStock(
        'farm-1',
        'u1',
        'eq-1',
        { adjustment: 1, reason: 'ADJUSTMENT' } as never,
        tx as never,
      ),
    ).rejects.toThrow(NotFoundException);
    expect(tx.equipment.updateMany).not.toHaveBeenCalled();
    expect(tx.equipmentStockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects a zero delta without touching the row', async () => {
    const tx = makeTx();
    tx.equipment.findFirst.mockResolvedValue(row(4));

    await expect(
      make().adjustStock(
        'farm-1',
        'u1',
        'eq-1',
        { adjustment: 0, reason: 'CORRECTION' } as never,
        tx as never,
      ),
    ).rejects.toThrow(new BadRequestException('Adjustment must be non-zero'));
    expect(tx.equipment.updateMany).not.toHaveBeenCalled();
    expect(tx.equipmentStockMovement.create).not.toHaveBeenCalled();
  });
});
