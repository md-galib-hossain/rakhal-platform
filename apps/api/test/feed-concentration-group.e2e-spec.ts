import request from 'supertest';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  loginAs,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';
import { concentrateDerivedFeedItemId, createFeedItem } from './utils/feed';

/**
 * W1 (T-20261221-galib-09): a TMR recipe can target an Animal Group (live membership). The requirement is the mean of
 * the current members' per-cow requirements, computed on read; Feed Today feeds every current member.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Feed Formulator — group target for TMR recipes (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let other: ThrowawayOwner;
  let baseItemId: string;
  let concentrateItemId: string;
  const run = `GT${Date.now()}`;
  const cows: string[] = [];
  const groups: string[] = [];
  const recipes: string[] = [];

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  const createCow = async (label: string, weightKg: number) => {
    const res = await request(server())
      .post(api('/cattle'))
      .set(...auth(owner))
      .send({
        tagNumber: `E2E-${run}-${label}`,
        gender: 'FEMALE',
      })
      .expect(201);
    const id = res.body.data.id as string;
    // Weight comes from the cattle record (the requirement engine reads `lastWeightKg`).
    await prisma.cattle.update({
      where: { id },
      data: { lastWeightKg: weightKg },
    });
    cows.push(id);
    return id;
  };
  const createGroup = async (label: string, cattleIds: string[]) => {
    const res = await request(server())
      .post(api('/animal-groups'))
      .set(...auth(owner))
      .send({ name: `E2E ${run} ${label}`, cattleIds })
      .expect(201);
    groups.push(res.body.data.id as string);
    return res.body.data.id as string;
  };
  const body = (name: string, extra: Record<string, unknown>) => ({
    kind: 'FEED_MIXTURE',
    name: `E2E ${run} ${name}`,
    items: [
      { feedItemId: baseItemId, amountKg: 5 },
      { feedItemId: concentrateItemId, amountKg: 0 },
    ],
    ...extra,
  });
  const createRecipe = async (
    name: string,
    extra: Record<string, unknown>,
    expected = 201,
  ) => {
    const res = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send(body(name, extra))
      .expect(expected);
    if (expected === 201) recipes.push(res.body.data.id as string);
    return res;
  };
  const stockOf = async (id: string): Promise<number> => {
    const res = await request(server())
      .get(api(`/inventory/feed-items/${id}`))
      .set(...auth(owner))
      .expect(200);
    return res.body.data.currentStock as number;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    other = await createThrowawayOwner(ctx, prisma, `E2E ${run} other farm`);
    baseItemId = await createFeedItem(ctx, owner, {
      name: `E2E ${run} base`,
      pricePerKg: 10,
      stockKg: 500,
    });
    concentrateItemId = await concentrateDerivedFeedItemId(ctx, owner);
  }, 90_000);

  afterAll(async () => {
    for (const id of recipes) {
      await request(server())
        .delete(api(`/feed/concentrations/${id}`))
        .set(...auth(owner));
    }
    for (const id of groups) {
      await request(server())
        .delete(api(`/animal-groups/${id}`))
        .set(...auth(owner));
    }
    for (const id of cows) {
      await request(server())
        .delete(api(`/cattle/${id}`))
        .set(...auth(owner));
    }
    await deleteThrowawayOwner(prisma, other).catch(() => undefined);
    await ctx.app.close();
  });

  it('creates a GROUP recipe scored against the mean of the current members, and membership is live', async () => {
    const a = await createCow('A', 400);
    const b = await createCow('B', 600);
    const groupId = await createGroup('Mean', [a, b]);
    const created = await createRecipe('Mean', {
      targetType: 'GROUP',
      animalGroupId: groupId,
    });
    const r = created.body.data;
    expect(r.target_type).toBe('GROUP');
    expect(r.animal_group_id).toBe(groupId);
    expect(r.animal_group_name).toBe(`E2E ${run} Mean`);
    expect(r.group_member_count).toBe(2);
    expect(r.group_removed).toBe(false);
    expect(r.cattle_id).toBeNull();

    // Mean of the two cows' own requirements (same engine as GET /feed/requirements?cattleIds=).
    const per = await request(server())
      .get(api(`/feed/requirements?cattleIds=${a},${b}`))
      .set(...auth(owner))
      .expect(200);
    const dm = (
      per.body.data.cows as { requirements: { dm_kg: number } }[]
    ).map((c) => c.requirements.dm_kg);
    expect(r.requirements.dm_kg).toBeCloseTo((dm[0] + dm[1]) / 2, 1);
    expect(r.balance_score).not.toBeNull();

    // The same mean is readable without a recipe (the builder's live preview).
    const preview = await request(server())
      .get(api(`/feed/requirements?animalGroupId=${groupId}`))
      .set(...auth(owner))
      .expect(200);
    expect(preview.body.data.group_member_count).toBe(2);
    expect(preview.body.data.requirements.dm_kg).toBeCloseTo(
      r.requirements.dm_kg,
      2,
    );

    // Live membership: a third cow joins, the next read counts her and moves the mean.
    const c = await createCow('C', 300);
    await request(server())
      .post(api(`/animal-groups/${groupId}/members`))
      .set(...auth(owner))
      .send({ cattleIds: [c] })
      .expect(201);
    const read = await request(server())
      .get(api(`/feed/concentrations/${r.id}`))
      .set(...auth(owner))
      .expect(200);
    expect(read.body.data.group_member_count).toBe(3);
    expect(read.body.data.requirements.dm_kg).not.toBe(r.requirements.dm_kg);
  });

  it('rejects an empty group, an unknown group, a cross-farm group and a group target without a group', async () => {
    const empty = await createGroup('Empty', []);
    await createRecipe(
      'Empty',
      { targetType: 'GROUP', animalGroupId: empty },
      400,
    );
    await createRecipe(
      'Unknown',
      { targetType: 'GROUP', animalGroupId: 'does-not-exist' },
      400,
    );
    const foreign = await prisma.animalGroup.create({
      data: { farmId: other.farmId, name: `E2E ${run} foreign` },
    });
    await createRecipe(
      'Foreign',
      { targetType: 'GROUP', animalGroupId: foreign.id },
      400,
    );
    await prisma.animalGroup.delete({ where: { id: foreign.id } });
    await createRecipe('NoGroup', { targetType: 'GROUP' }, 400);
  });

  it('update moves a recipe between GROUP and HERD without tripping the DB check', async () => {
    const a = await createCow('U', 450);
    const groupId = await createGroup('Update', [a]);
    const created = await createRecipe('Update', {
      targetType: 'HERD',
      targetWeightKg: 500,
      targetMilkL: 15,
    });
    const id = created.body.data.id as string;
    const toGroup = await request(server())
      .patch(api(`/feed/concentrations/${id}`))
      .set(...auth(owner))
      .send({ targetType: 'GROUP', animalGroupId: groupId })
      .expect(200);
    expect(toGroup.body.data.target_type).toBe('GROUP');
    expect(toGroup.body.data.animal_group_id).toBe(groupId);
    const toHerd = await request(server())
      .patch(api(`/feed/concentrations/${id}`))
      .set(...auth(owner))
      .send({ targetType: 'HERD', targetWeightKg: 500, targetMilkL: 15 })
      .expect(200);
    expect(toHerd.body.data.target_type).toBe('HERD');
    expect(toHerd.body.data.animal_group_id).toBeNull();
    expect(toHerd.body.data.group_member_count).toBeNull();
  });

  it('a recipe whose group was deleted says so and has no requirement', async () => {
    const a = await createCow('D', 450);
    const groupId = await createGroup('Deleted', [a]);
    const created = await createRecipe('Deleted', {
      targetType: 'GROUP',
      animalGroupId: groupId,
    });
    await request(server())
      .delete(api(`/animal-groups/${groupId}`))
      .set(...auth(owner))
      .expect(200);
    const read = await request(server())
      .get(api(`/feed/concentrations/${created.body.data.id}`))
      .set(...auth(owner))
      .expect(200);
    expect(read.body.data.group_removed).toBe(true);
    expect(read.body.data.requirements).toBeNull();
    expect(read.body.data.balance_score).toBeNull();
    // Feed Today refuses until a group is chosen again.
    await request(server())
      .post(api('/feed/distributions'))
      .set(...auth(owner))
      .send({ concentrationId: created.body.data.id })
      .expect(400);
  });

  it('flags a mixed group whose hungriest member needs more than the average ration gives', async () => {
    const small = await createCow('S', 250);
    const big = await createCow('B2', 800);
    const groupId = await createGroup('Mixed', [small, big]);
    const created = await createRecipe('Mixed', {
      targetType: 'GROUP',
      animalGroupId: groupId,
    });
    expect(created.body.data.mixed_group_warning).toMatchObject({
      member_count: 2,
      underfed_members: 1,
    });
    const same = await createGroup('Alike', [
      await createCow('X1', 500),
      await createCow('X2', 500),
    ]);
    const alike = await createRecipe('Alike', {
      targetType: 'GROUP',
      animalGroupId: same,
    });
    expect(alike.body.data.mixed_group_warning).toBeNull();
  });

  it('Feed Today logs for every current member: amounts are per cow x members, one breakdown row each, replay-safe', async () => {
    const a = await createCow('F1', 450);
    const b = await createCow('F2', 450);
    const groupId = await createGroup('Feed', [a, b]);
    const created = await createRecipe('Feed', {
      targetType: 'GROUP',
      animalGroupId: groupId,
    });
    const before = await stockOf(baseItemId);
    const key = `group-feed-${run}`;
    const first = await request(server())
      .post(api('/feed/distributions'))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({ concentrationId: created.body.data.id })
      .expect(201);
    // 5 kg per cow x 2 members = 10 kg drawn.
    expect(before - (await stockOf(baseItemId))).toBeCloseTo(10, 2);
    const rows = await prisma.feedDistributionCattleItem.findMany({
      where: { distributionId: first.body.data.id as string },
    });
    expect(rows.map((r) => r.cattleId).sort()).toEqual([a, b].sort());
    const replay = await request(server())
      .post(api('/feed/distributions'))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({ concentrationId: created.body.data.id })
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(before - (await stockOf(baseItemId))).toBeCloseTo(10, 2);
  });
});
