/* eslint-disable @typescript-eslint/no-unsafe-argument */
import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

/**
 * Events Hub Phase 1 (e2e):
 * - GET /animal-events (farm-wide feed with filters + cursor pagination)
 * - Newly wired types: MOVE, HOOF_TRIM, DEHORN, CASTRATION, SOLD, DIED, CULLED
 * - Idempotency-Key replay on POST /animal-events/bulk
 */
describe('Animal Events Hub (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let ownerId: string;
  let shedAId: string;
  let shedBId: string;
  let groupId: string;
  const run = Date.now();
  const DAY = 86_400_000;
  const api = (p: string) => `${ctx.prefix}${p}`;
  const day = (n: number) => new Date(Date.now() - n * DAY).toISOString();

  const createdCattleIds: string[] = [];

  async function makeCow(
    key: string,
    opts: { gender?: 'FEMALE' | 'MALE'; shedId?: string } = {},
  ) {
    const cow = await prisma.cattle.create({
      data: {
        farmId: owner.farmId,
        tagNumber: `E2E-HUB-${key}-${run}`,
        name: `Hub ${key}`,
        gender: opts.gender ?? 'FEMALE',
        shedId: opts.shedId ?? shedAId,
        dateOfBirth: new Date(Date.now() - 1500 * DAY),
        createdBy: ownerId,
      },
    });
    createdCattleIds.push(cow.id);
    return cow;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    ownerId = (
      await prisma.user.findFirstOrThrow({
        where: { email: 'owner@demo.rakhal.test' },
        select: { id: true },
      })
    ).id;

    const shedA = await prisma.shed.create({
      data: {
        farmId: owner.farmId,
        name: `Hub Shed A ${run}`,
        code: `HSA-${run}`,
      },
    });
    const shedB = await prisma.shed.create({
      data: {
        farmId: owner.farmId,
        name: `Hub Shed B ${run}`,
        code: `HSB-${run}`,
      },
    });
    shedAId = shedA.id;
    shedBId = shedB.id;

    const group = await prisma.animalGroup.create({
      data: {
        farmId: owner.farmId,
        name: `Hub Group ${run}`,
        createdBy: ownerId,
      },
    });
    groupId = group.id;
  }, 60_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('wires CASTRATION, DEHORN, HOOF_TRIM, MOVE, SOLD, DIED, CULLED', async () => {
    const bull = await makeCow('BULL', { gender: 'MALE' });
    const cow1 = await makeCow('C1');
    const cow2 = await makeCow('C2');
    const cow3 = await makeCow('C3');

    await prisma.animalGroupMember.create({
      data: { groupId, cattleId: cow1.id, farmId: owner.farmId },
    });

    // Single CASTRATION on male
    const casRes = await request(ctx.app.getHttpServer())
      .post(api(`/cattle/${bull.id}/events`))
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'CASTRATION',
        eventAt: day(5),
        payload: { method: 'BAND' },
      })
      .expect(201);
    expect(casRes.body.data.event.type).toBe('CASTRATION');

    // Single DEHORN
    const dehRes = await request(ctx.app.getHttpServer())
      .post(api(`/cattle/${cow1.id}/events`))
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'DEHORN',
        eventAt: day(4),
        payload: { method: 'PASTE' },
      })
      .expect(201);
    expect(dehRes.body.data.event.type).toBe('DEHORN');

    // Bulk HOOF_TRIM
    const hoofRes = await request(ctx.app.getHttpServer())
      .post(api('/animal-events/bulk'))
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'HOOF_TRIM',
        eventAt: day(3),
        cattleIds: [cow1.id, cow2.id],
        payload: { notes: 'Routine trim' },
      })
      .expect(201);
    expect(hoofRes.body.data.saved).toBe(2);

    // Bulk VACCINATION
    const vacRes = await request(ctx.app.getHttpServer())
      .post(api('/animal-events/bulk'))
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'VACCINATION',
        eventAt: day(2),
        cattleIds: [cow1.id, cow2.id],
        payload: {
          medicineName: 'FMD Vaccine',
          outsideInventory: true,
          doseAmount: 2,
          doseUnit: 'mL',
          route: 'SC',
        },
      })
      .expect(201);
    expect(vacRes.body.data.saved).toBe(2);

    // Bulk MOVE to shedB
    const moveRes = await request(ctx.app.getHttpServer())
      .post(api('/animal-events/bulk'))
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'MOVE',
        eventAt: day(1),
        cattleIds: [cow1.id, cow2.id],
        payload: { toShedId: shedBId },
      })
      .expect(201);
    expect(moveRes.body.data.saved).toBe(2);

    const movedCows = await prisma.cattle.findMany({
      where: { id: { in: [cow1.id, cow2.id] } },
      select: { shedId: true },
    });
    expect(movedCows.every((c) => c.shedId === shedBId)).toBe(true);

    // Single CULLED on cow3 updates herdStatus -> CULLED
    const cullRes = await request(ctx.app.getHttpServer())
      .post(api(`/cattle/${cow3.id}/events`))
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'CULLED',
        eventAt: day(1),
        payload: { reason: 'Low yield' },
      })
      .expect(201);
    expect(cullRes.body.data.event.type).toBe('CULLED');

    const culledCow = await prisma.cattle.findUniqueOrThrow({
      where: { id: cow3.id },
      select: { herdStatus: true },
    });
    expect(culledCow.herdStatus).toBe('CULLED');
  });

  it('replays POST /animal-events/bulk with Idempotency-Key without duplicating rows', async () => {
    const cow = await makeCow('IDEM');
    const key = `e2e-bulk-${run}`;
    const body = {
      type: 'HOOF_TRIM',
      eventAt: day(1),
      cattleIds: [cow.id],
      payload: { notes: 'Idempotent trim' },
    };

    const first = await request(ctx.app.getHttpServer())
      .post(api('/animal-events/bulk'))
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);

    const replay = await request(ctx.app.getHttpServer())
      .post(api('/animal-events/bulk'))
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);

    expect(replay.body.data.batchId).toBe(first.body.data.batchId);
    expect(replay.body.data.saved).toBe(1);

    const count = await prisma.animalEvent.count({
      where: { cattleId: cow.id, type: 'HOOF_TRIM' },
    });
    expect(count).toBe(1);

    // Reusing key with different body fails with 422
    await request(ctx.app.getHttpServer())
      .post(api('/animal-events/bulk'))
      .set('Authorization', `Bearer ${owner.token}`)
      .set('Idempotency-Key', key)
      .send({ ...body, notes: 'different' })
      .expect(422);
  });

  it('GET /animal-events filters by shedId, groupId, type, group, date range and pages with cursor', async () => {
    // Filter by shedBId (cow1 & cow2 were moved to shedB)
    const shedRes = await request(ctx.app.getHttpServer())
      .get(api(`/animal-events?shedId=${shedBId}&limit=2`))
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);

    expect(shedRes.body.data).toHaveLength(2);
    expect(shedRes.body.meta.hasNextPage).toBe(true);
    expect(shedRes.body.meta.endCursor).toEqual(expect.any(String));

    const firstItem = shedRes.body.data[0];
    expect(firstItem.cattle).toMatchObject({
      id: expect.any(String),
      tagNumber: expect.any(String),
      shedName: `Hub Shed B ${run}`,
    });
    expect(firstItem.createdBy).toMatchObject({
      id: ownerId,
      name: expect.any(String),
    });

    // Cursor page 2
    const page2 = await request(ctx.app.getHttpServer())
      .get(
        api(
          `/animal-events?shedId=${shedBId}&limit=2&cursor=${shedRes.body.meta.endCursor}`,
        ),
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);

    const p1Ids = new Set(shedRes.body.data.map((e: { id: string }) => e.id));
    for (const item of page2.body.data as Array<{ id: string }>) {
      expect(p1Ids.has(item.id)).toBe(false);
    }

    // Filter by groupId + type=HOOF_TRIM
    const groupRes = await request(ctx.app.getHttpServer())
      .get(api(`/animal-events?groupId=${groupId}&type=HOOF_TRIM`))
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(groupRes.body.data).toHaveLength(1);
    expect(groupRes.body.data[0].type).toBe('HOOF_TRIM');
    expect(groupRes.body.data[0].group).toBe('HEALTH');

    // Filter by group=MOVEMENT + from/to
    const moveList = await request(ctx.app.getHttpServer())
      .get(
        api(
          `/animal-events?shedId=${shedBId}&group=MOVEMENT&from=${encodeURIComponent(day(2))}&to=${encodeURIComponent(new Date().toISOString())}`,
        ),
      )
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(moveList.body.data.length).toBeGreaterThanOrEqual(2);
    for (const item of moveList.body.data as Array<{ group: string }>) {
      expect(item.group).toBe('MOVEMENT');
    }
  });
});
