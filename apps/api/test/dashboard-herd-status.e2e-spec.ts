import request from 'supertest';
import {
  BreedingMethod,
  BreedingStatus,
  CattleGender,
  HerdStatus,
  Prisma,
  ReproductionState,
} from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { CacheService } from 'src/core/cache/cache.service';
import { FarmSettingsService } from 'src/modules/farm-settings/farm-settings.service';
import {
  AuthedUser,
  bearer,
  createTestApp,
  loginAs,
  TestContext,
} from './utils/e2e';

describe('Dashboard — herd-status disposedBreakdown, fatteningCount, repeatBreederCount (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let cache: CacheService;
  let farmSettings: FarmSettingsService;
  let owner: AuthedUser;
  let ownerUserId: string;

  const createdCattleIds: string[] = [];

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  const uniqueTag = (prefix: string) =>
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    cache = ctx.app.get(CacheService);
    farmSettings = ctx.app.get(FarmSettingsService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    const user = await prisma.user.findFirstOrThrow({
      where: { email: 'owner@demo.rakhal.test' },
      select: { id: true },
    });
    ownerUserId = user.id;
  }, 30_000);

  afterAll(async () => {
    if (createdCattleIds.length > 0) {
      await prisma.breedingEvent.deleteMany({
        where: { cattleId: { in: createdCattleIds } },
      });
      await prisma.reproductionProfile.deleteMany({
        where: { cattleId: { in: createdCattleIds } },
      });
      await prisma.animalEvent.deleteMany({
        where: { cattleId: { in: createdCattleIds } },
      });
      await prisma.cattle.deleteMany({
        where: { id: { in: createdCattleIds } },
      });
    }
    await cache.deleteByPrefix(`dashboard:batch:${owner.farmId}`);
    await ctx.app.close();
  });

  it('returns accurate disposedBreakdown, fatteningCount, and repeatBreederCount on herd-status and overview-batch', async () => {
    const baselineRes = await request(server())
      .get(api('/dashboard/herd-status'))
      .set(...bearer(owner))
      .expect(200);

    const baseline = baselineRes.body.data;
    expect(baseline.disposedBreakdown).toEqual(
      expect.objectContaining({
        total: expect.any(Number),
        sold: expect.any(Number),
        culled: expect.any(Number),
        deceased: expect.any(Number),
      }),
    );
    expect(typeof baseline.fatteningCount).toBe('number');
    expect(typeof baseline.repeatBreederCount).toBe('number');

    const settings = await farmSettings.getEffective(owner.farmId);
    const threshold = settings.reproRepeatBreederThreshold;

    const createCow = async (data: {
      herdStatus: HerdStatus;
      gender?: CattleGender;
      deletedAt?: Date | null;
    }) => {
      const cow = await prisma.cattle.create({
        data: {
          farm: { connect: { id: owner.farmId } },
          creator: { connect: { id: ownerUserId } },
          tagNumber: uniqueTag('E2E-DASH'),
          gender: data.gender ?? CattleGender.FEMALE,
          herdStatus: data.herdStatus,
          deletedAt: data.deletedAt ?? null,
          dateOfBirth: new Date('2022-01-01T00:00:00.000Z'),
        },
      });
      createdCattleIds.push(cow.id);
      return cow;
    };

    // 1. Disposed cattle: 1 SOLD, 1 CULLED, 1 DECEASED + 1 soft-deleted SOLD (excluded)
    const soldCow = await createCow({ herdStatus: HerdStatus.SOLD });
    await createCow({ herdStatus: HerdStatus.CULLED });
    await createCow({ herdStatus: HerdStatus.DECEASED });
    await createCow({
      herdStatus: HerdStatus.SOLD,
      deletedAt: new Date(),
    });

    // 2. Fattening cattle: 1 active + 1 sold (excluded)
    const activeFattening = await createCow({
      herdStatus: HerdStatus.ACTIVE,
      gender: CattleGender.CASTRATED_MALE,
    });
    await prisma.animalEvent.createMany({
      data: [
        {
          farmId: owner.farmId,
          cattleId: activeFattening.id,
          type: 'ENTER_FATTENING',
          status: 'ACTIVE',
          eventAt: new Date('2026-01-01T00:00:00.000Z'),
          recordedById: ownerUserId,
        },
        {
          farmId: owner.farmId,
          cattleId: soldCow.id,
          type: 'ENTER_FATTENING',
          status: 'ACTIVE',
          eventAt: new Date('2026-01-01T00:00:00.000Z'),
          recordedById: ownerUserId,
        },
      ],
    });

    // 3. Repeat breeders: 1 active non-pregnant female with `threshold` breedings + 1 pregnant female (excluded)
    const repeatCow = await createCow({ herdStatus: HerdStatus.ACTIVE });
    const pregnantCow = await createCow({ herdStatus: HerdStatus.ACTIVE });

    await prisma.reproductionProfile.createMany({
      data: [
        {
          cattleId: repeatCow.id,
          reproductiveStatus: ReproductionState.OPEN,
          lastCalvingDate: new Date('2026-01-01T00:00:00.000Z'),
        },
        {
          cattleId: pregnantCow.id,
          reproductiveStatus: ReproductionState.PREGNANT,
          lastCalvingDate: new Date('2026-01-01T00:00:00.000Z'),
        },
      ],
    });

    const breedingsData: Prisma.BreedingEventCreateManyInput[] = [];
    for (let i = 1; i <= threshold; i += 1) {
      breedingsData.push({
        cattleId: repeatCow.id,
        breedingDate: new Date(Date.UTC(2026, 1, i)),
        breedingMethod: BreedingMethod.AI,
        breedingNumber: i,
        status: BreedingStatus.FAILED,
      });
      breedingsData.push({
        cattleId: pregnantCow.id,
        breedingDate: new Date(Date.UTC(2026, 1, i)),
        breedingMethod: BreedingMethod.AI,
        breedingNumber: i,
        status: BreedingStatus.PREGNANT,
      });
    }
    await prisma.breedingEvent.createMany({ data: breedingsData });

    const updatedRes = await request(server())
      .get(api('/dashboard/herd-status'))
      .set(...bearer(owner))
      .expect(200);

    const updated = updatedRes.body.data;
    expect(updated.disposedBreakdown).toEqual({
      total: baseline.disposedBreakdown.total + 3,
      sold: baseline.disposedBreakdown.sold + 1,
      culled: baseline.disposedBreakdown.culled + 1,
      deceased: baseline.disposedBreakdown.deceased + 1,
    });
    expect(updated.fatteningCount).toBe(baseline.fatteningCount + 1);
    expect(updated.repeatBreederCount).toBe(baseline.repeatBreederCount + 1);

    // Clear batch cache and verify overview-batch embeds the exact same herdStatus
    await cache.deleteByPrefix(`dashboard:batch:${owner.farmId}`);
    const batchRes = await request(server())
      .get(api('/dashboard/overview-batch'))
      .set(...bearer(owner))
      .expect(200);

    expect(batchRes.body.data.herdStatus).toEqual(updated);
  });
});
