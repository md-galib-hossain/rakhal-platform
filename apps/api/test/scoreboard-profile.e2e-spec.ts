import { randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  previousSeason,
  seasonOf,
} from '../src/modules/rating/application/season';
import { SubscriptionAccessService } from '../src/modules/subscription/application/services/subscription-access.service';
import {
  AuthedUser,
  bearer,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  loginAs,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

/**
 * Rakhal IDs and the profiles behind them (ADR-009 "Rakhal IDs"). Its own farms, deleted afterwards; the rating rows are
 * written directly. Requires the dev stack up + `pnpm seed`.
 */
describe('Scoreboard profiles (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let mine: ThrowawayOwner;
  let rival: ThrowawayOwner;
  let worker: AuthedUser;
  const month = seasonOf(new Date());
  const last = previousSeason(month);
  const farmId: Record<string, string> = {};
  const id: Record<string, string> = {};
  const secret = `E2E-TAG-${randomUUID().slice(0, 8)}`;

  const get = (path: string, who: AuthedUser = mine.owner) =>
    request(ctx.app.getHttpServer())
      .get(`${ctx.prefix}/scoreboard${path}`)
      .set(...bearer(who));

  async function makePro(who: ThrowawayOwner) {
    const plan = await prisma.subscriptionPlan.findFirstOrThrow({
      where: { name: 'Pro' },
      select: { id: true },
    });
    await prisma.farmSubscription.deleteMany({ where: { farmId: who.farmId } });
    await prisma.farmSubscription.create({
      data: {
        farmId: who.farmId,
        subscriptionPlanId: plan.id,
        status: 'ACTIVE',
        startsAt: new Date(),
      },
    });
    await ctx.app.get(SubscriptionAccessService).invalidateFarm(who.farmId);
  }

  async function farm(who: ThrowawayOwner, key: string, score: number) {
    await makePro(who);
    const row = await prisma.farm.update({
      where: { id: who.farmId },
      // The same name on purpose: the ID is what tells them apart.
      data: { name: 'Jamuna Dairy', district: 'Bogura' },
      select: { publicId: true },
    });
    farmId[key] = row.publicId;
    for (const m of [last, month])
      await prisma.farmRatingMonth.create({
        data: {
          farmId: who.farmId,
          month: m,
          score,
          milkPoints: 1,
          healthPoints: 1,
          breedingPoints: 1,
          recordPoints: 1,
          litresPerCow: 7.77,
          loggedDays: 25,
          streakDays: 25,
          animals: 3,
          herdSize: '1-10',
          ratedOn: new Date(),
        },
      });
  }

  async function cow(who: ThrowawayOwner, name: string | null, score: number) {
    const row = await prisma.cattle.create({
      data: {
        farmId: who.farmId,
        name,
        tagNumber: `${secret}-${name}`,
        gender: 'FEMALE',
        createdBy: who.userId,
        ratingMonths: {
          create: [last, month].map((m) => ({
            farmId: who.farmId,
            month: m,
            category: 'COW',
            score,
            litresPerDay: 13.37,
            ratedOn: new Date(),
          })),
        },
      },
      select: { id: true, publicId: true },
    });
    id[name ?? 'unnamed'] = row.publicId;
    return row;
  }

  const join = (who: ThrowawayOwner) =>
    prisma.scoreboardParticipation.create({
      data: {
        farmId: who.farmId,
        joinedBy: who.userId,
        acceptedTermsAt: new Date(),
      },
    });

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    mine = await createThrowawayOwner(ctx, prisma, 'E2E Board Mine');
    rival = await createThrowawayOwner(ctx, prisma, 'E2E Board Rival');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
    await farm(mine, 'mine', 99.1);
    await farm(rival, 'rival', 99.9);
    await cow(mine, 'Rani', 99.2);
    const lali = await cow(rival, 'Lali', 99.8);
    await cow(rival, null, 99.5);
    await prisma.ratingBadge.createMany({
      data: ['2026-10', '2026-11'].map((subjectKey) => ({
        farmId: rival.farmId,
        cattleId: lali.id,
        code: 'TOP_MILKER',
        subjectKey,
      })),
    });
    await join(mine);
  }, 60_000);

  afterAll(async () => {
    for (const who of [mine, rival].filter(Boolean)) {
      const ofFarm = { where: { farmId: who.farmId } };
      await prisma.scoreboardParticipation.deleteMany({
        where: { farmId: who.farmId },
      });
      await prisma.cattle.deleteMany({ where: { farmId: who.farmId } });
      for (const step of [
        () => prisma.farmSubscription.deleteMany(ofFarm),
        () => prisma.farmModuleSettings.deleteMany(ofFarm),
        () => prisma.breed.deleteMany(ofFarm),
      ])
        await step().catch(() => undefined);
      await deleteThrowawayOwner(prisma, who);
    }
    await ctx.app.close();
  }, 60_000);

  it('every farm and animal has its own ID in the agreed form', () => {
    expect(farmId.mine).toMatch(/^F-[2-9BCDFGHJ-NP-TV-Z]{5}$/);
    expect(id.Rani).toMatch(/^A-[2-9BCDFGHJ-NP-TV-Z]{6}$/);
    expect(farmId.mine).not.toBe(farmId.rival);
    expect(new Set(Object.values(id)).size).toBe(3);
  });

  it('a farm that has not joined is not found, the same as an unknown ID', async () => {
    const hidden = await get(`/farms/${farmId.rival}`).expect(404);
    const unknown = await get('/farms/F-22222').expect(404);
    expect(hidden.body.message).toEqual(unknown.body.message);
    await get(`/animals/${id.Lali}`).expect(404);
    await get('/animals/A-222222').expect(404);
  });

  it('shows a joined farm: score, places, badges and best animals, nothing private', async () => {
    await join(rival);
    // Typed by hand in lower case works too.
    const { body } = await get(`/farms/${farmId.rival.toLowerCase()}`).expect(
      200,
    );
    expect(body.data).toMatchObject({
      public_id: farmId.rival,
      name: 'Jamuna Dairy',
      district: 'Bogura',
      is_own: false,
      month,
      score: 99.9,
      rank: 1,
      badges: ['TOP_MILKER'],
      top_animals: [
        { public_id: id.Lali, name: 'Lali', category: 'COW', score: 99.8 },
        { public_id: id.unnamed, name: null, category: 'COW', score: 99.5 },
      ],
    });
    expect(body.data.history.map((h: { month: string }) => h.month)).toEqual([
      month,
      last,
    ]);
    const text = JSON.stringify(body);
    for (const hidden of [rival.farmId, rival.userId, secret, '7.77', '13.37'])
      expect(text).not.toContain(hidden);
  });

  it('shows an animal of a joined farm, and an own one the way others see it', async () => {
    const { body } = await get(`/animals/${id.Lali}`).expect(200);
    expect(body.data).toMatchObject({
      name: 'Lali',
      category: 'COW',
      is_own: false,
      farm: { public_id: farmId.rival, name: 'Jamuna Dairy' },
      rank: 1,
      badges: ['TOP_MILKER'],
    });
    const text = JSON.stringify(body);
    for (const hidden of [rival.farmId, secret, '13.37'])
      expect(text).not.toContain(hidden);
    const own = (await get(`/animals/${id.Rani}`).expect(200)).body.data;
    expect(own).toMatchObject({ is_own: true, rank: 3 });
  });

  it('leaves out a badge hidden on the animal', async () => {
    const where = { publicId: id.Lali };
    await prisma.cattle.update({
      where,
      data: { hiddenBadgeCodes: ['TOP_MILKER'] },
    });
    try {
      for (const path of [`/animals/${id.Lali}`, `/farms/${farmId.rival}`])
        expect((await get(path).expect(200)).body.data.badges).toEqual([]);
    } finally {
      await prisma.cattle.update({ where, data: { hiddenBadgeCodes: [] } });
    }
  });

  it('the boards carry the IDs', async () => {
    const res = await get('/leaderboard?per_page=3').expect(200);
    const lali = res.body.data.entries.find(
      (e: { name: string }) => e.name === 'Lali',
    );
    expect(lali).toMatchObject({
      public_id: id.Lali,
      farm_public_id: farmId.rival,
      cattle_id: null,
    });
    const farms = await get('/leaderboard?view=top_firms&herd_size=1-10');
    expect(
      farms.body.data.entries.map(
        (e: { farm_public_id: string }) => e.farm_public_id,
      ),
    ).toContain(farmId.rival);
    const summary = await get('/summary').expect(200);
    expect(summary.body.data.farm_public_id).toBe(farmId.mine);
  });

  it('an animal removed as a mistake has no profile and is not listed', async () => {
    const mark = (deletedAt: Date | null) =>
      prisma.cattle.update({
        where: { publicId: id.unnamed },
        data: { deletedAt },
      });
    await mark(new Date());
    await get(`/animals/${id.unnamed}`).expect(404);
    const { body } = await get(`/farms/${farmId.rival}`).expect(200);
    expect(body.data.top_animals).toHaveLength(1);
    await mark(null);
    await get(`/animals/${id.unnamed}`).expect(200);
  });

  it('needs the board permission, a Pro plan and a well-formed ID', async () => {
    await get(`/farms/${farmId.rival}`, worker).expect(403);
    await request(ctx.app.getHttpServer())
      .get(`${ctx.prefix}/scoreboard/farms/${farmId.rival}`)
      .expect(401);
    await get(`/farms/${rival.farmId}`).expect(400);
    await get(`/animals/${farmId.rival}`).expect(400);
    await prisma.farmSubscription.deleteMany({
      where: { farmId: mine.farmId },
    });
    await ctx.app.get(SubscriptionAccessService).invalidateFarm(mine.farmId);
    await get(`/farms/${farmId.rival}`).expect(403);
    await get(`/animals/${id.Lali}`).expect(403);
  });

  it('a farm that leaves is gone at once', async () => {
    await makePro(mine);
    await get(`/farms/${farmId.rival}`).expect(200);
    await prisma.scoreboardParticipation.deleteMany({
      where: { farmId: rival.farmId },
    });
    await get(`/farms/${farmId.rival}`).expect(404);
    await get(`/animals/${id.Lali}`).expect(404);
  });
});
