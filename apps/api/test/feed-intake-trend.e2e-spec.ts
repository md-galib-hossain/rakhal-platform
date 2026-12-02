import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

describe('Feed Intake Trend (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let feedItemId: string;
  let cow: string;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');

    const c = await request(server())
      .post(api('/cattle'))
      .set(...auth(owner))
      .send({
        tagNumber: `E2E-TREND-${Date.now()}`,
        gender: 'FEMALE',
        weightKg: 420,
      })
      .expect(201);
    cow = c.body.data.id as string;

    const ing = await request(server())
      .post(api('/feed/ingredients/custom'))
      .set(...auth(owner))
      .send({
        name: `E2E Trend Ingredient ${Date.now()}`,
        pricePerKg: 12,
        dmPct: 80,
        cpPct: 16,
      })
      .expect(201);

    const fi = await request(server())
      .post(api('/inventory/feed-items'))
      .set(...auth(owner))
      .send({
        name: `E2E Trend Feed ${Date.now()}`,
        feedClass: 'CONCENTRATE',
        ingredientId: ing.body.data.id,
        unitId: 'unit_kg',
        currentStock: 500,
        costPerUnit: 12,
        purchaseDate: new Date().toISOString(),
      })
      .expect(201);
    feedItemId = fi.body.data.id as string;
  }, 30_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('returns 404 for unknown cattle and 400 for invalid days query', async () => {
    await request(server())
      .get(api('/feed/cattle/non-existent-cow/intake-trend'))
      .set(...auth(owner))
      .expect(404);

    await request(server())
      .get(api(`/feed/cattle/${cow}/intake-trend?days=0`))
      .set(...auth(owner))
      .expect(400);

    await request(server())
      .get(api(`/feed/cattle/${cow}/intake-trend?days=31`))
      .set(...auth(owner))
      .expect(400);
  });

  it('returns daily trend with logged vs unlogged days and excludes voided rows', async () => {
    // First fetch to get farm's current 3-day window dates
    const initial = await request(server())
      .get(api(`/feed/cattle/${cow}/intake-trend?days=3`))
      .set(...auth(owner))
      .expect(200);

    expect(initial.body.data.cattle_id).toBe(cow);
    expect(initial.body.data.days).toBe(3);
    expect(typeof initial.body.data.expected_dm_kg).toBe('number');
    expect(initial.body.data.points).toHaveLength(3);

    const [oldestDate, middleDate, todayDate] = (
      initial.body.data.points as Array<{ date: string }>
    ).map((p) => p.date);

    // Log on todayDate (10 kg offered, 2 kg refusal, 80% DM -> net 8 kg, DM 6.4 kg)
    await request(server())
      .post(api('/feed/grid/confirm'))
      .set(...auth(owner))
      .send({
        date: todayDate,
        sourceType: 'FEED_ITEM',
        feedItemId,
        entries: [{ cattleId: cow, offeredKg: 10, refusalKg: 2 }],
      })
      .expect(201);

    // Log on oldestDate and then void it -> should behave as unlogged
    const voidTarget = await request(server())
      .post(api('/feed/grid/confirm'))
      .set(...auth(owner))
      .send({
        date: oldestDate,
        sourceType: 'FEED_ITEM',
        feedItemId,
        entries: [{ cattleId: cow, offeredKg: 5 }],
      })
      .expect(201);

    const distId = voidTarget.body.data.id as string;
    const item = await prisma.feedDistributionCattleItem.findFirstOrThrow({
      where: { distributionId: distId, cattleId: cow },
    });
    await request(server())
      .post(api(`/feed/grid/distributions/${distId}/cattle/${item.id}/void`))
      .set(...auth(owner))
      .send({ reason: 'e2e trend void' })
      .expect(201);

    const res = await request(server())
      .get(api(`/feed/cattle/${cow}/intake-trend?days=3`))
      .set(...auth(owner))
      .expect(200);

    expect(res.body.data.points).toEqual([
      {
        date: oldestDate,
        offered_kg: null,
        refusal_kg: null,
        net_as_fed_kg: null,
        actual_dm_kg: null,
        is_logged: false,
      },
      {
        date: middleDate,
        offered_kg: null,
        refusal_kg: null,
        net_as_fed_kg: null,
        actual_dm_kg: null,
        is_logged: false,
      },
      {
        date: todayDate,
        offered_kg: 10,
        refusal_kg: 2,
        net_as_fed_kg: 8,
        actual_dm_kg: 6.4,
        is_logged: true,
      },
    ]);
  });
});
