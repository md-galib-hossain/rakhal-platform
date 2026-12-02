import { EventRegistry } from '../../domain/event-registry';
import { AnimalEventsController } from './animal-events.controller';

describe('AnimalEventsController.bulk idempotency', () => {
  const types = { list: jest.fn() };
  const timeline = { listFarm: jest.fn() };
  const bulkEvents = { bulk: jest.fn() };
  const permissions = {
    assertPermissions: jest.fn().mockResolvedValue(undefined),
  };
  const idempotency = { run: jest.fn() };
  const controller = new AnimalEventsController(
    types as never,
    timeline as never,
    bulkEvents as never,
    permissions as never,
    idempotency as never,
    EventRegistry.withCatalogue(),
  );

  const req = { auth: { user: { permissionsVersion: 1 } } } as never;
  const dto = {
    type: 'HOOF_TRIM' as const,
    eventAt: '2026-10-01T10:00:00.000Z',
    cattleIds: ['cow-1'],
  };

  beforeEach(() => jest.clearAllMocks());

  it('wraps bulk write with IdempotencyService.run when not dryRun and key is present', async () => {
    const bulkRes = { dryRun: false, batchId: 'b-1', saved: 1 };
    bulkEvents.bulk.mockResolvedValue(bulkRes);
    idempotency.run.mockImplementation(
      async (_input: unknown, fn: () => Promise<unknown>) => ({
        result: await fn(),
        replayed: false,
      }),
    );

    const res = await controller.bulk(
      req,
      'farm-1',
      'user-1',
      undefined,
      'idem-key-1234',
      dto,
    );

    expect(idempotency.run).toHaveBeenCalledWith(
      {
        farmId: 'farm-1',
        userId: 'user-1',
        endpoint: 'animal-events.bulk',
        key: 'idem-key-1234',
        body: dto,
      },
      expect.any(Function),
    );
    expect(res).toEqual(bulkRes);
  });

  it('skips IdempotencyService when dryRun=true', async () => {
    const dryRes = { dryRun: true, batchId: null, saved: 0 };
    bulkEvents.bulk.mockResolvedValue(dryRes);

    const res = await controller.bulk(
      req,
      'farm-1',
      'user-1',
      'true',
      'idem-key-1234',
      dto,
    );

    expect(idempotency.run).not.toHaveBeenCalled();
    expect(bulkEvents.bulk).toHaveBeenCalledWith('farm-1', 'user-1', dto, {
      dryRun: true,
    });
    expect(res).toEqual(dryRes);
  });
});
