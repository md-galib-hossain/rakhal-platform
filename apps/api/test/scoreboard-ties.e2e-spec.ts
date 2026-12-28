import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { BadgeService } from '../src/modules/rating/application/badge.service';
import {
  previousSeason,
  seasonOf,
} from '../src/modules/rating/application/season';
import { SubscriptionAccessService } from '../src/modules/subscription/application/services/subscription-access.service';
import {
  bearer,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

/**
 * Equal scores never share a place (ADR-009 "Equal scores"): the list, the pages of the list, the profile and the badge
 * all agree. Its own farms, deleted afterwards. Requires the dev stack up + `pnpm seed`.
 */
describe('Scoreboard ties (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  const owners: ThrowawayOwner[] = [];
  const month = seasonOf(new Date());
  const last = previousSeason(month);
  /** Far in the past, so no real farm is in it. */
  const closed = '2001-01';
  const publicId: Record<string, string> = {};
  const cattleId: Record<string, string> = {};
  const draw = (m: string, id: string) =>
    createHash('md5').update(`${m}:${id}`).digest('hex');

  const get = async (path: string) =>
    (
      await request(ctx.app.getHttpServer())
        .get(`${ctx.prefix}/scoreboard${path}`)
        .set(...bearer(owners[0].owner))
        .expect(200)
    ).body;

  const farmMonth = (
    farmId: string,
    m: string,
    litresPerCow: number,
    loggedDays: number,
    herdSize = '1-10',
  ) =>
    prisma.farmRatingMonth.create({
      data: {
        farmId,
        month: m,
        score: 100,
        milkPoints: 40,
        healthPoints: 25,
        breedingPoints: 20,
        recordPoints: 15,
        litresPerCow,
        loggedDays,
        streakDays: 0,
        animals: 3,
        herdSize,
        ratedOn: new Date(),
      },
    });

  async function cow(
    name: string,
    now: [number | null, number | null],
    before: [number | null, number | null] = [null, null],
  ) {
    const { farmId, userId } = owners[0];
    const row = (m: string, [tieMerit, tieRecords]: typeof now) => ({
      farmId,
      month: m,
      category: 'COW',
      score: 100,
      litresPerDay: 20,
      tieMerit,
      tieRecords,
      ratedOn: new Date(),
    });
    const made = await prisma.cattle.create({
      data: {
        farmId,
        name,
        tagNumber: `E2E-TIE-${name}`,
        gender: 'FEMALE',
        createdBy: userId,
        ratingMonths: { create: [row(month, now), row(last, before)] },
      },
      select: { id: true, publicId: true },
    });
    publicId[name] = made.publicId;
    cattleId[name] = made.id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    for (let i = 0; i < 5; i++) {
      const who = await createThrowawayOwner(ctx, prisma, `E2E Tie ${i}`);
      owners.push(who);
      await prisma.scoreboardParticipation.create({
        data: {
          farmId: who.farmId,
          joinedBy: who.userId,
          acceptedTermsAt: new Date(),
        },
      });
      // Farm 0 has the most litres, 1 and 2 differ in days only, 3 and 4 only by the draw.
      await farmMonth(
        who.farmId,
        month,
        [40, 35, 35, 30, 30][i],
        [20, 30, 25, 25, 25][i],
      );
      await farmMonth(
        who.farmId,
        closed,
        [40, 35, 35, 30, 30][i],
        [20, 30, 25, 25, 25][i],
      );
    }
    await farmMonth(owners[0].farmId, last, 30, 30);
    const plan = await prisma.subscriptionPlan.findFirstOrThrow({
      where: { name: 'Pro' },
      select: { id: true },
    });
    const { farmId } = owners[0];
    await prisma.farmSubscription.deleteMany({ where: { farmId } });
    await prisma.farmSubscription.create({
      data: {
        farmId,
        subscriptionPlanId: plan.id,
        status: 'ACTIVE',
        startsAt: new Date(),
      },
    });
    await ctx.app.get(SubscriptionAccessService).invalidateFarm(farmId);
    await cow('Merit', [2, 10]);
    await cow('Days', [1.5, 30]);
    await cow('Fewer', [1.5, 20]);
    await cow('DrawA', [1.2, 20]);
    await cow('DrawB', [1.2, 20]);
    await cow('Unknown', [null, null]);
  }, 90_000);

  afterAll(async () => {
    for (const who of owners) {
      const ofFarm = { where: { farmId: who.farmId } };
      await prisma.scoreboardParticipation.deleteMany(ofFarm);
      await prisma.cattle.deleteMany(ofFarm);
      for (const step of [
        () => prisma.farmSubscription.deleteMany(ofFarm),
        () => prisma.farmModuleSettings.deleteMany(ofFarm),
        () => prisma.breed.deleteMany(ofFarm),
      ])
        await step().catch(() => undefined);
      await deleteThrowawayOwner(prisma, who);
    }
    await ctx.app.close();
  }, 90_000);

  const byDraw = (m: string, names: string[]) =>
    [...names].sort((a, b) =>
      draw(m, cattleId[a]) < draw(m, cattleId[b]) ? -1 : 1,
    );

  it('own animals: merit, then records, then the draw, with unknown last', async () => {
    const { data } = await get('/animals?category=COW');
    const rows = (data.entries as { name: string; rank: number }[]).filter(
      (r) => publicId[r.name],
    );
    expect(rows.map((r) => r.name)).toEqual([
      'Merit',
      'Days',
      'Fewer',
      ...byDraw(month, ['DrawA', 'DrawB']),
      'Unknown',
    ]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('a finished month without tie data is ordered by its own draw', async () => {
    const { data } = await get(`/animals?category=COW&month=${last}`);
    expect((data.entries as { name: string }[]).map((r) => r.name)).toEqual(
      byDraw(last, Object.keys(cattleId)),
    );
  });

  it('the profile shows the same place as the public list, and pages do not repeat one', async () => {
    const path = '/leaderboard?scope=national&view=star_cows&category=COW';
    const all = (await get(`${path}&per_page=50`)).data.entries as {
      public_id: string;
      rank: number;
    }[];
    expect(all.map((r) => r.rank)).toEqual(all.map((_, i) => i + 1));
    for (const name of Object.keys(publicId)) {
      const listed = all.find((r) => r.public_id === publicId[name])!;
      const profile = (await get(`/animals/${publicId[name]}`)).data;
      expect(profile.rank).toBe(listed.rank);
    }
    const pages = [
      ...(await get(`${path}&per_page=3&page=1`)).data.entries,
      ...(await get(`${path}&per_page=3&page=2`)).data.entries,
    ] as { public_id: string }[];
    expect(pages.map((r) => r.public_id)).toEqual(
      all.slice(0, 6).map((r) => r.public_id),
    );
    const best = (await get(`/farms/${await farmPublicId(0)}`)).data;
    expect(
      best.top_animals.slice(0, 3).map((a: { name: string }) => a.name),
    ).toEqual(['Merit', 'Days', 'Fewer']);
  });

  const farmPublicId = async (i: number) =>
    (
      await prisma.farm.findUniqueOrThrow({
        where: { id: owners[i].farmId },
        select: { publicId: true },
      })
    ).publicId;

  it('farms: litres per cow, then days logged, then the draw', async () => {
    const places: number[] = [];
    for (let i = 0; i < 5; i++)
      places.push((await get(`/farms/${await farmPublicId(i)}`)).data.rank);
    expect(new Set(places).size).toBe(5);
    expect(places[0]).toBeLessThan(places[1]);
    expect(places[1]).toBeLessThan(places[2]);
    expect(places[2]).toBeLessThan(Math.min(places[3], places[4]));
    expect(places[3] < places[4]).toBe(
      draw(month, owners[3].farmId) < draw(month, owners[4].farmId),
    );
  });

  it('the Top 3 badge goes to exactly three farms, though all five have the same score', async () => {
    const badges = ctx.app.get(BadgeService);
    for (const o of owners) await badges.closeSeason(o.farmId, closed);
    const won = await prisma.ratingBadge.findMany({
      where: { code: 'SEASON_TOP3', subjectKey: closed },
      select: { farmId: true },
    });
    expect(won.map((b) => b.farmId).sort()).toEqual(
      owners
        .slice(0, 3)
        .map((o) => o.farmId)
        .sort(),
    );
  });
});
