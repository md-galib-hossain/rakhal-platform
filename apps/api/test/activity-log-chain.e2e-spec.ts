import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { ActivityLogService } from '../src/modules/activity/application/services/activity-log.service';
import { createTestApp, TestContext } from './utils/e2e';

/**
 * Activity Log hash chain under concurrent writes. Runs against real Postgres because the
 * race is between transactions. Uses its own farm, since chains forked before the fix stay
 * forked and the demo farm cannot be asserted valid.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Activity Log hash chain (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let farmId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    const owner = await prisma.user.findFirstOrThrow({
      where: { email: 'owner@demo.rakhal.test' },
      select: { id: true },
    });
    const farm = await prisma.farm.create({
      data: {
        name: 'E2E Chain Farm',
        slug: `e2e-chain-${Date.now()}`,
        ownerId: owner.id,
      },
      select: { id: true },
    });
    farmId = farm.id;
  });

  afterAll(async () => {
    if (farmId) {
      await prisma.activityLog.deleteMany({ where: { farmId } });
      await prisma.farm.delete({ where: { id: farmId } });
    }
    await ctx?.app.close();
  });

  it('stays one unbroken chain when entries are recorded concurrently', async () => {
    const service = ctx.app.get(ActivityLogService);

    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        service.record({
          farmId,
          module: 'GENERAL',
          eventTitle: 'Concurrent entry',
          actionDetails: `entry ${i}`,
        }),
      ),
    );

    const rows = await prisma.activityLog.findMany({
      where: { farmId },
      select: { prevHash: true },
    });
    expect(rows).toHaveLength(20);
    expect(new Set(rows.map((r) => r.prevHash)).size).toBe(20);
    await expect(service.verifyChain(farmId)).resolves.toEqual({
      valid: true,
      entries: 20,
      brokenAt: null,
    });
  });
});
