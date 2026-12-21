import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';
import { postFeedItem } from './utils/feed';

/**
 * Inventory feed item as the single source of feed definitions (M28): an item needs no catalogue
 * link, carries its own nutrition profile and a reference price, and a recipe line referencing it
 * works with or without stock. Covers: (1) the bag-unit stock-decrement conversion through
 * `kgPerUnit`; (2) RAKHAL-426, feeding a non-kg item with no `kgPerUnit` is rejected rather than
 * silently skipped; (3) the effective price follows the newest lot, falling back to the item's
 * reference price (a `costPerUnit` edit with no lot sets the reference price); (4) the `MINERAL`
 * feed class round-trips; (5) RBAC (shared `inventory.*` permissions).
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Feed item single source (e2e)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let worker: AuthedUser;
  let prisma: PrismaService;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  beforeAll(async () => {
    ctx = await createTestApp();
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
    prisma = ctx.app.get(PrismaService);
  }, 30_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('converts a non-kg unit through kgPerUnit when decrementing (bag-unit regression)', async () => {
    const feedItem = await postFeedItem(ctx, owner, {
      name: `E2E Bag Item ${Date.now()}-${Math.random()}`,
      feedClass: 'FORAGE',
      extra: {
        unitId: 'unit_bag',
        kgPerUnit: 2,
        initialStock: 100,
        costPerUnit: 20,
        defaultCostPerUnit: 20,
        purchaseDate: new Date().toISOString(),
      },
    });
    const feedItemId = feedItem.body.data.id as string;
    expect(feedItem.body.data.effectivePricePerKg).toBe(10); // 20 per bag / 2 kg per bag

    const conc = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name: `E2E Bag Regression Formula ${Date.now()}`,
        items: [{ feedItemId, amountKg: 4 }],
      })
      .expect(201);

    // 4 actual kg / 2 kg-per-bag = 2 bags.
    await request(server())
      .post(api('/feed/distributions'))
      .set(...auth(owner))
      .send({ concentrationId: conc.body.data.id })
      .expect(201);

    const after = await request(server())
      .get(api(`/inventory/feed-items/${feedItemId}`))
      .set(...auth(owner))
      .expect(200);
    expect(after.body.data.currentStock).toBe(98); // 100 - (4kg / 2kg-per-bag)
  });

  /**
   * RAKHAL-426: a COUNT/VOLUME-unit `FeedItem` with no `kgPerUnit` used to be skipped silently; the
   * direct-by-id path now throws (`FeedFeedingGridService#confirm` -> `computeFeedItemUsage`).
   */
  it('rejects feeding a non-kg feed item with no kgPerUnit instead of silently skipping it (RAKHAL-426)', async () => {
    const feedItem = await postFeedItem(ctx, owner, {
      name: `E2E Unitless Bag Item ${Date.now()}-${Math.random()}`,
      feedClass: 'FORAGE',
      extra: {
        unitId: 'unit_bag',
        // kgPerUnit intentionally omitted: the defect scenario.
        initialStock: 100,
        costPerUnit: 20,
        defaultCostPerUnit: 20,
        purchaseDate: new Date().toISOString(),
      },
    });
    const feedItemId = feedItem.body.data.id as string;

    // `confirm` scopes to the farm's ACTIVE herd: pick an ACTIVE animal explicitly.
    const cow = await prisma.cattle.findFirst({
      where: { farmId: owner.farmId, herdStatus: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    if (!cow) throw new Error('demo farm has no cattle to feed in this test');

    const res = await request(server())
      .post(api('/feed/grid/confirm'))
      .set(...auth(owner))
      .send({
        date: new Date().toISOString().slice(0, 10),
        sourceType: 'FEED_ITEM',
        feedItemId,
        entries: [{ cattleId: cow.id, offeredKg: 4 }],
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('kg-per-unit');

    const after = await request(server())
      .get(api(`/inventory/feed-items/${feedItemId}`))
      .set(...auth(owner))
      .expect(200);
    expect(after.body.data.currentStock).toBe(100); // unchanged: rejected, not silently skipped
  });

  it('effective price: the newest lot wins, the reference price covers an item with no lot', async () => {
    const noLot = await postFeedItem(ctx, owner, {
      name: `E2E Price Item ${Date.now()}-${Math.random()}`,
      pricePerKg: 8,
    });
    const id = noLot.body.data.id as string;
    expect(noLot.body.data.batches).toHaveLength(0);
    expect(noLot.body.data.effectivePricePerKg).toBe(8);

    // No lot yet: a price edit moves the reference price.
    const edited = await request(server())
      .patch(api(`/inventory/feed-items/${id}`))
      .set(...auth(owner))
      .send({ costPerUnit: 15 })
      .expect(200);
    expect(edited.body.data.defaultCostPerUnit).toBe(15);
    expect(edited.body.data.effectivePricePerKg).toBe(15);

    // A lot at another cost takes over as the effective price; the reference price stays.
    const restocked = await request(server())
      .post(api(`/inventory/feed-items/${id}/batches`))
      .set(...auth(owner))
      .send({
        currentStock: 10,
        costPerUnit: 21,
        purchaseDate: '2026-02-10T00:00:00.000Z',
      })
      .expect(201);
    expect(restocked.body.data.effectivePricePerKg).toBe(21);
    expect(restocked.body.data.defaultCostPerUnit).toBe(15);
  });

  it('round-trips the MINERAL feed class end to end', async () => {
    const feedItem = await postFeedItem(ctx, owner, {
      name: `E2E Mineral Item ${Date.now()}-${Math.random()}`,
      feedClass: 'MINERAL',
      extra: {
        feedSubType: 'PREMIX',
        unitId: 'unit_bag',
        kgPerUnit: 5,
        initialStock: 10,
        costPerUnit: 400,
        defaultCostPerUnit: 400,
        purchaseDate: new Date().toISOString(),
      },
    });

    expect(feedItem.body.data.feedClass).toBe('MINERAL');
    expect(feedItem.body.data.feedSubType).toBe('PREMIX');

    const list = await request(server())
      .get(api('/inventory/feed-items?feedClass=MINERAL&limit=100'))
      .set(...auth(owner))
      .expect(200);
    expect(
      (list.body.data as Array<{ id: string }>).some(
        (i) => i.id === feedItem.body.data.id,
      ),
    ).toBe(true);
  });

  describe('RBAC (unchanged: shared inventory.* permissions)', () => {
    it('403s a worker creating a feed item (inventory.create is manager+)', async () => {
      await request(server())
        .post(api('/inventory/feed-items'))
        .set(...auth(worker))
        .send({
          nutrition: { dmPct: 90, cpPct: 12, meMjPerKgDm: 10 },
          name: 'Worker Attempt',
          feedClass: 'FORAGE',
          unitId: 'unit_kg',
          initialStock: 1,
          costPerUnit: 1,
          purchaseDate: new Date().toISOString(),
        })
        .expect(403);
    });

    it('200s a worker reading feed items (inventory.read is worker-ok)', async () => {
      await request(server())
        .get(api('/inventory/feed-items'))
        .set(...auth(worker))
        .expect(200);
    });
  });
});
