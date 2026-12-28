import { randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AqrRatingService } from '../src/modules/rating/application/aqr-rating.service';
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

const DAY = 86_400_000;

/**
 * ADR-009: AQR is computed from records, explained line by line, and drives the scoreboard. Runs on its own farms, all
 * deleted afterwards. Requires the dev stack up + `pnpm seed` (plans).
 */
describe('AQR rating + scoreboard (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let ratings: AqrRatingService;
  let mine: ThrowawayOwner;
  let rival: ThrowawayOwner;
  const district = `E2E-${randomUUID().slice(0, 8)}`;
  const month = seasonOf(new Date());
  const last = previousSeason(month);
  const cows: Record<string, string> = {};

  const get = (path: string, who = mine) =>
    request(ctx.app.getHttpServer())
      .get(`${ctx.prefix}${path}`)
      .set(...bearer(who.owner));
  /** Storage key of the farm's day `n` days ago. */
  const day = (n: number) => {
    const local = new Date(Date.now() + 6 * 3_600_000);
    return new Date(
      Date.UTC(
        local.getUTCFullYear(),
        local.getUTCMonth(),
        local.getUTCDate() - n,
      ),
    );
  };

  /** A cow in milk since `dim` days, giving `litres` a day (two sessions) for the last `days` days. */
  async function cow(
    farm: ThrowawayOwner,
    name: string,
    litres: number,
    { dim = 90, days = 25 } = {},
  ) {
    const { id } = await prisma.cattle.create({
      data: {
        farmId: farm.farmId,
        name,
        tagNumber: `E2E-AQR-${name}`,
        gender: 'FEMALE',
        dateOfBirth: new Date(Date.now() - 1800 * DAY),
        productionStatus: 'MILKING',
        createdBy: farm.userId,
        enteredHerdAt: new Date(Date.now() - 400 * DAY),
        reproductionProfile: {
          create: { totalCalvings: 3, lastCalvingDate: day(dim) },
        },
        lactations: { create: { lactationNumber: 3, startDate: day(dim) } },
      },
      select: { id: true },
    });
    await prisma.milkLogEntry.createMany({
      data: Array.from({ length: days }, (_, i) => i + 1).flatMap((n) =>
        (['MORNING', 'EVENING'] as const).map((session) => ({
          farmId: farm.farmId,
          cattleId: id,
          // Some old rows carry a time of day; they still count as one day.
          logDate:
            session === 'EVENING'
              ? new Date(day(n).getTime() + 8 * 3_600_000)
              : day(n),
          session,
          yieldL: litres / 2,
          disposition: 'SALEABLE' as const,
          submitted: true,
          createdBy: farm.userId,
          createdAt: new Date(day(n).getTime() + 12 * 3_600_000),
        })),
      ),
    });
    cows[name] = id;
    return id;
  }

  async function makePro(farmId: string) {
    const plan = await prisma.subscriptionPlan.findFirstOrThrow({
      where: { name: 'Pro' },
      select: { id: true },
    });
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
  }

  async function cleanUp(farm?: ThrowawayOwner) {
    if (!farm) return;
    const where = { farmId: farm.farmId };
    const ofHerd = { where: { cattle: where } };
    const steps = [
      () => prisma.milkLogEntry.deleteMany({ where }),
      () => prisma.lactation.deleteMany(ofHerd),
      () => prisma.reproductionProfile.deleteMany(ofHerd),
      () => prisma.weightRecord.deleteMany(ofHerd),
      () => prisma.healthTask.deleteMany({ where }),
      () => prisma.healthCase.deleteMany({ where }),
      () => prisma.activityLog.deleteMany({ where }),
      () => prisma.notificationSchedule.deleteMany({ where }),
      () => prisma.notification.deleteMany({ where }),
      () => prisma.task.deleteMany({ where }),
      () => prisma.cattle.deleteMany({ where }),
      () => prisma.scoreboardParticipation.deleteMany({ where }),
      () => prisma.farmSubscription.deleteMany({ where }),
      () => prisma.farmModuleSettings.deleteMany({ where }),
      () => prisma.breed.deleteMany({ where }),
    ];
    for (const step of steps) await step().catch(() => undefined);
    await deleteThrowawayOwner(prisma, farm);
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    ratings = ctx.app.get(AqrRatingService);
    mine = await createThrowawayOwner(ctx, prisma, 'E2E AQR Mine');
    rival = await createThrowawayOwner(ctx, prisma, 'E2E AQR Rival');
    await prisma.farm.updateMany({
      where: { id: { in: [mine.farmId, rival.farmId] } },
      data: { district },
    });
    await cow(mine, 'Rani', 22);
    await cow(mine, 'Moyna', 9);
    await cow(rival, 'Lali', 26);
  }, 60_000);

  afterAll(async () => {
    await cleanUp(mine);
    await cleanUp(rival);
    await ctx.app.close();
  });

  it('explains a score whose lines add up, with the litres it really used', async () => {
    const { body } = await get(`/cattle/${cows.Rani}/aqr`).expect(200);
    const a = body.data;
    // 25 logged days; day 65 to 89 since calving, where 18 L is expected.
    expect(a.parts[0].lines[0]).toMatchObject({
      code: 'milk_yield',
      params: { litres: 22, expected: 18, days: 25 },
    });
    expect(a.score).toBe(91.7);
    const sum = a.parts
      .flatMap((p: { lines: { points: number }[] }) => p.lines)
      .reduce((s: number, l: { points: number }) => s + l.points, 0);
    expect(sum).toBeCloseTo(a.score, 5);
    expect(a.rules.part_max.COW).toEqual({
      milk: 55,
      health: 25,
      breeding: 20,
    });
    const stored = await prisma.cattle.findUniqueOrThrow({
      where: { id: cows.Rani },
    });
    expect(stored.aqrScore).toBe(a.score);
  });

  it('reporting a sickness lowers the score at once, by severity', async () => {
    const before = (
      await prisma.cattle.findUniqueOrThrow({ where: { id: cows.Rani } })
    ).aqrScore!;
    const res = await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/health/cases`)
      .set(...bearer(mine.owner))
      .send({
        cattleId: cows.Rani,
        note: 'E2E AQR',
        careType: 'CURATIVE',
        condition: 'MILK_FEVER',
        priority: 'LOW',
      })
      .expect(201);
    const sick = await prisma.cattle.findUniqueOrThrow({
      where: { id: cows.Rani },
    });
    // Milk fever is never "low": it counts as HIGH, 12 points.
    expect(sick.aqrScore).toBeCloseTo(before - 12, 5);

    await request(ctx.app.getHttpServer())
      .delete(`${ctx.prefix}/health/cases/${res.body.data.id}`)
      .set(...bearer(mine.owner))
      .expect((r) => expect([200, 204]).toContain(r.status));
    const undone = await prisma.cattle.findUniqueOrThrow({
      where: { id: cows.Rani },
    });
    expect(undone.aqrScore).toBeCloseTo(before, 5);
  });

  it('an animal without records has no score, and the reason is given', async () => {
    const res = await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/cattle`)
      .set(...bearer(mine.owner))
      .send({ tagNumber: `E2E-AQR-new-${Date.now()}`, gender: 'FEMALE' })
      .expect(201);
    expect(res.body.data.aqrScore).toBeNull();
    const { body } = await get(`/cattle/${res.body.data.id}/aqr`).expect(200);
    expect(body.data).toMatchObject({
      category: 'HEIFER',
      score: null,
      missing: { code: 'no_birth_date' },
    });
  });

  it('never shows another farm’s animal', async () => {
    await get(`/cattle/${cows.Rani}/aqr`, rival).expect(404);
  });

  it('own farm ranking, summary and trend work without the Pro plan', async () => {
    await prisma.animalRatingMonth.createMany({
      data: [
        { cattleId: cows.Rani, score: 60 },
        { cattleId: cows.Moyna, score: 70 },
      ].map((r) => ({
        ...r,
        month: last,
        farmId: mine.farmId,
        category: 'COW',
        ratedOn: day(31),
      })),
    });
    const board = await get('/scoreboard/animals').expect(200);
    expect(
      board.body.data.entries.map((e: { name: string }) => e.name),
    ).toEqual(['Rani', 'Moyna']);
    expect(board.body.data.entries[0]).toMatchObject({
      rank: 1,
      rank_change: 1,
      is_own: true,
      litres_per_day: 22,
    });
    const past = await get(`/scoreboard/animals?month=${last}`).expect(200);
    expect(past.body.data.entries[0].name).toBe('Moyna');

    const s = (await get('/scoreboard/summary').expect(200)).body.data;
    // (22 + 9) L over 2 cows in milk.
    expect(s).toMatchObject({
      litres_per_cow: 15.5,
      logged_days: 25,
      streak_days: 25,
      herd_size: '1-10',
      leaderboard_joined: false,
    });
    expect(s.score).toBeCloseTo(
      s.parts.reduce((t: number, p: { points: number }) => t + p.points, 0),
      5,
    );

    const hl = await get('/cattle/highlights').expect(200);
    expect(hl.body.data.aqr_change_pct).toBeGreaterThan(0);
    const ov = await get(`/cattle/${cows.Rani}/overview`).expect(200);
    expect(ov.body.data.aqr_change_pct).toBeGreaterThan(0);
  });

  it('badges are earned once, however often the farm is refreshed', async () => {
    await ratings.refreshFarm(mine.farmId);
    await ratings.refreshFarm(mine.farmId);
    const { body } = await get('/scoreboard/badges').expect(200);
    const codes = body.data.entries.map((b: { code: string }) => b.code);
    expect(codes.filter((c: string) => c === 'STREAK_7')).toHaveLength(1);
    expect(codes).not.toContain('STREAK_30');
    expect(codes).toContain('HEALTHY_90');
  });

  it('comparing with other farms needs Pro, a district and the owner’s consent', async () => {
    const join = (who: ThrowawayOwner, ok = true) =>
      request(ctx.app.getHttpServer())
        .post(`${ctx.prefix}/scoreboard/join`)
        .set(...bearer(who.owner))
        .send({ accept_data_visibility_terms: ok });
    await get('/scoreboard/leaderboard').expect(403);
    await makePro(mine.farmId);
    await makePro(rival.farmId);
    await join(mine, false).expect(400);
    await prisma.farm.update({
      where: { id: mine.farmId },
      data: { district: null },
    });
    await join(mine).expect(400);
    await prisma.farm.update({
      where: { id: mine.farmId },
      data: { district },
    });
    await join(mine).expect(201);

    const url = '/scoreboard/leaderboard?scope=district';
    await ratings.refreshFarm(rival.farmId);
    const alone = (await get(url).expect(200)).body.data;
    expect(alone.entries.map((e: { name: string }) => e.name)).toEqual([
      'Rani',
      'Moyna',
    ]);

    await join(rival).expect(201);
    const both = (await get(url).expect(200)).body.data;
    expect(both.entries.map((e: { name: string }) => e.name)).toEqual([
      'Lali',
      'Rani',
      'Moyna',
    ]);
    // Other farms: name, farm, district and score only.
    expect(both.entries[0]).toMatchObject({
      is_own: false,
      cattle_id: null,
      tag: null,
      litres_per_day: null,
    });
    expect(both.own[0]).toMatchObject({ name: 'Rani', rank: 2 });

    // An animal without a name must not show its tag to other farms.
    const lali = { farmId: rival.farmId, name: 'Lali' };
    const { count } = await prisma.cattle.updateMany({
      where: lali,
      data: { name: null },
    });
    expect(count).toBe(1);
    const unnamed = (await get(url).expect(200)).body.data;
    expect(unnamed.entries[0]).toMatchObject({ is_own: false, name: null });
    expect(JSON.stringify(unnamed)).not.toContain('E2E-AQR-Lali');

    const farms = (await get(`${url}&view=top_firms`).expect(200)).body.data;
    expect(farms).toMatchObject({ herd_size: '1-10', meta: { total: 2 } });
    expect(farms.own[0].rank).toBe(2);
    expect(JSON.stringify(farms)).not.toContain(rival.farmId);
  });

  it('an animal that leaves the herd loses its place this season but keeps past ones', async () => {
    await prisma.cattle.update({
      where: { id: cows.Moyna },
      data: { herdStatus: 'SOLD' },
    });
    await ratings.refreshFarm(mine.farmId);
    const names = async (m: string) =>
      (
        await get(`/scoreboard/animals?month=${m}`).expect(200)
      ).body.data.entries.map((e: { name: string }) => e.name);
    expect(await names(month)).toEqual(['Rani']);
    expect(await names(last)).toContain('Moyna');
  });
});
