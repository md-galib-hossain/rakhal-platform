import request from 'supertest';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';
import { createFeedItem } from './utils/feed';

/**
 * T-20261227-galib-09: `GET /feed/concentrations/:id/usage`, the list of active plans and live recipes the app shows
 * before a recipe is archived.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Feed Formulator — recipe usage (e2e)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let worker: AuthedUser;
  let baseItemId: string;
  let mixerId: string;
  let promotedItemId: string;
  const run = `US${Date.now()}`;
  const recipeIds: string[] = [];
  const planIds: string[] = [];

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const names = (rows: { name: string }[]) => rows.map((r) => r.name);

  const createRecipe = async (body: Record<string, unknown>) => {
    const res = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send(body)
      .expect(201);
    recipeIds.push(res.body.data.id as string);
    return res.body.data.id as string;
  };

  const createPlan = async (name: string, line: Record<string, unknown>) => {
    const res = await request(server())
      .post(api('/feed/plans'))
      .set(...auth(owner))
      .send({ name, lines: [{ kgPerDay: 2, ...line }] })
      .expect(201);
    planIds.push(res.body.data.id as string);
    return res.body.data.id as string;
  };

  const usage = (id: string, u: AuthedUser = owner) =>
    request(server())
      .get(api(`/feed/concentrations/${id}/usage`))
      .set(...auth(u));

  beforeAll(async () => {
    ctx = await createTestApp();
    // The demo owner is a member of many leftover farms, and `loginAs` takes the first one, which may be on a plan
    // without the formulator. The worker belongs to Demo Farm only: log the owner in to that same farm.
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
    const login = await request(server())
      .post(api('/auth/login'))
      .send({
        email: 'owner@demo.rakhal.test',
        password: 'DemoPass123',
        farmId: worker.farmId,
      })
      .expect((r) => expect(r.body.data.accessToken).toBeTruthy());
    owner = {
      token: login.body.data.accessToken as string,
      farmId: worker.farmId,
    };
    baseItemId = await createFeedItem(ctx, owner, {
      name: `E2E ${run} base`,
      pricePerKg: 10,
      stockKg: 200,
    });
    mixerId = await createRecipe({
      kind: 'CONCENTRATE_TEMPLATE',
      name: `E2E ${run} mixer`,
      items: [{ feedItemId: baseItemId, amountKg: 10 }],
    });
  }, 60_000);

  afterAll(async () => {
    for (const id of planIds) {
      await request(server())
        .delete(api(`/feed/plans/${id}?removeAssignments=true`))
        .set(...auth(owner));
    }
    for (const id of recipeIds) {
      await request(server())
        .delete(api(`/feed/concentrations/${id}`))
        .set(...auth(owner));
    }
    await ctx.app.close();
  });

  it('is empty for a recipe nothing uses', async () => {
    const res = await usage(mixerId).expect(200);
    expect(res.body.data).toEqual({ plans: [], recipes: [] });
  });

  it('lists a plan that names the recipe, and drops it once the plan is archived', async () => {
    const planId = await createPlan(`E2E ${run} direct`, {
      lineType: 'PREPARED',
      concentrationId: mixerId,
    });
    const before = await usage(mixerId).expect(200);
    expect(before.body.data.plans).toEqual([
      { id: planId, name: `E2E ${run} direct`, applied: false },
    ]);

    await request(server())
      .delete(api(`/feed/plans/${planId}`))
      .set(...auth(owner))
      .expect(200);
    const after = await usage(mixerId).expect(200);
    expect(after.body.data.plans).toEqual([]);
  });

  it('lists plans and recipes that use the item a finalized mixer is published as', async () => {
    const fin = await request(server())
      .post(api(`/feed/concentrations/${mixerId}/finalize`))
      .set(...auth(owner))
      .send({})
      .expect(201);
    promotedItemId = fin.body.data.feed_item.id as string;
    await createRecipe({
      kind: 'FEED_MIXTURE',
      name: `E2E ${run} tmr`,
      targetType: 'HERD',
      targetWeightKg: 500,
      targetMilkL: 15,
      items: [{ feedItemId: promotedItemId, amountKg: 3 }],
    });
    await createPlan(`E2E ${run} via item`, {
      lineType: 'FEED_ITEM',
      feedItemId: promotedItemId,
    });

    const res = await usage(mixerId).expect(200);
    expect(names(res.body.data.plans)).toEqual([`E2E ${run} via item`]);
    expect(names(res.body.data.recipes)).toEqual([`E2E ${run} tmr`]);
  });

  it('marks a plan that is applied to an animal', async () => {
    const cow = await request(server())
      .post(api('/cattle'))
      .set(...auth(owner))
      .send({ tagNumber: `E2E-${run}`, gender: 'FEMALE', weightKg: 400 })
      .expect(201);
    const cowId = cow.body.data.id as string;
    await request(server())
      .post(api(`/feed/plans/${planIds.at(-1)}/apply`))
      .set(...auth(owner))
      .send({ targetType: 'INDIVIDUAL', cattleIds: [cowId] })
      .expect(201);

    const res = await usage(mixerId).expect(200);
    expect(res.body.data.plans[0].applied).toBe(true);

    await request(server())
      .delete(api(`/cattle/${cowId}`))
      .set(...auth(owner))
      .send({ reason: 'archived' })
      .expect(200);
  });

  it('a worker (feed.read) can read it; an unknown recipe is 404', async () => {
    await usage(mixerId, worker).expect(200);
    await usage('does-not-exist').expect(404);
  });
});
