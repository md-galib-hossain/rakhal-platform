import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  loginAs,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';
import {
  concentrateDerivedFeedItemId,
  createFeedItem,
  postFeedItem,
  stockFeedItem,
} from './utils/feed';
import { seededCashAccountId } from './utils/finance';
import { STARTER_FEED_CATALOGUE } from '../src/modules/inventory/domain/starter-feed-catalogue';

/**
 * M28 (ADR-026): the inventory `FeedItem` is the single source of feed definitions. Its existence is
 * independent of stock, so it can be created with zero stock, formulated against (Concentrate Mixer,
 * TMR) without stock, restocked without losing its nutrition, drained to zero without disappearing, and
 * a finalized concentrate is published as a zero-stock item kept in sync with its recipe. New farms
 * start with the starter catalogue as zero-stock items.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Inventory feed item as the single source (e2e, M28)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let prisma: PrismaService;
  let ownerUserId: string;
  let financialAccountId: string;
  let concentrateDerivedId: string;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  const getItem = async (id: string) =>
    (
      await request(server())
        .get(api(`/inventory/feed-items/${id}`))
        .set(...auth(owner))
        .expect(200)
    ).body.data;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    ownerUserId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'owner@demo.rakhal.test' },
      })
    ).id;
    financialAccountId = await seededCashAccountId(ctx, owner);
    concentrateDerivedId = await concentrateDerivedFeedItemId(ctx, owner);
    expect(ownerUserId).toBeTruthy();
  }, 40_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('creates an item with ZERO stock; it is formulated against (Mixer + TMR) with item nutrition and price, and the inventory check reports the shortfall', async () => {
    const itemId = await createFeedItem(ctx, owner, {
      name: `E2E-M28 Zero ${Date.now()}-${Math.random()}`,
      pricePerKg: 10,
      dmPct: 90,
      cpPct: 20,
    });
    const item = await getItem(itemId);
    expect(item.currentStock).toBe(0);
    expect(item.batches).toHaveLength(0);
    expect(item.nutritionProfileId).toBeTruthy();

    // Concentrate Mixer: virtual cost + nutrition with nothing on the shelf.
    const mixer = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name: `E2E-M28 Mixer ${Date.now()}-${Math.random()}`,
        items: [{ feedItemId: itemId, amountKg: 5 }],
      })
      .expect(201);
    expect(mixer.body.data.totals.total_cost_tk).toBe(50); // 5 kg x 10
    expect(mixer.body.data.totals.cp_kg).toBe(0.9); // 5 x 90% DM x 20% CP

    // TMR calc: the same zero-stock item next to a concentrate-derived line.
    const tmr = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'FEED_MIXTURE',
        name: `E2E-M28 TMR ${Date.now()}-${Math.random()}`,
        targetType: 'HERD',
        targetWeightKg: 450,
        targetMilkL: 15,
        durationDays: 30,
        items: [
          { feedItemId: itemId, amountKg: 4 },
          { feedItemId: concentrateDerivedId, amountKg: 0 },
        ],
      })
      .expect(201);
    expect(tmr.body.data.totals.total_cost_tk).toBe(40);

    // Real stock is still needed to finalize: a clear shortfall, nothing deducted or produced.
    const check = await request(server())
      .get(api(`/feed/concentrations/${tmr.body.data.id}/inventory-check`))
      .set(...auth(owner))
      .expect(200);
    expect(check.body.data.can_finalize).toBe(false);
    expect(check.body.data.shortfalls[0]).toMatchObject({
      needed_kg: 4,
      available_kg: 0,
    });
    const blocked = await request(server())
      .post(api(`/feed/concentrations/${tmr.body.data.id}/finalize`))
      .set(...auth(owner))
      .send({ financialAccountId });
    expect(blocked.status).toBe(400);
    expect((blocked.body as { message?: string }).message).toContain(
      'Not enough',
    );
  });

  it('creates an item with initial stock: one lot, lot cost beats the reference price', async () => {
    const res = await postFeedItem(ctx, owner, {
      name: `E2E-M28 Stocked ${Date.now()}-${Math.random()}`,
      pricePerKg: 6,
      stockKg: 40,
      lotCostPerKg: 9,
    });
    const item = res.body.data;
    expect(item.batches).toHaveLength(1);
    expect(item.currentStock).toBe(40);
    expect(item.defaultCostPerUnit).toBe(6);
    expect(item.effectiveCostPerUnit).toBe(9);
    expect(item.effectivePricePerKg).toBe(9);
    expect(item.batches[0].nutritionProfileId).toBe(item.nutritionProfileId);
  });

  it('restock adds a lot and keeps the item nutrition profile', async () => {
    const itemId = await createFeedItem(ctx, owner, {
      name: `E2E-M28 Restock ${Date.now()}-${Math.random()}`,
      cpPct: 18,
      stockKg: 10,
    });
    const before = await getItem(itemId);
    await stockFeedItem(ctx, owner, itemId, { qtyKg: 25, costPerKg: 7 });
    const after = await getItem(itemId);
    expect(after.batches).toHaveLength(2);
    expect(after.currentStock).toBe(35);
    expect(after.nutritionProfileId).toBe(before.nutritionProfileId);
    expect(after.nutrition.cpPct).toBe(18);
    expect(after.batches[1].nutritionProfileId).toBe(before.nutritionProfileId);
  });

  it('draining the stock to zero keeps the item (not archived, still listed and formulatable)', async () => {
    const name = `E2E-M28 Drain ${Date.now()}-${Math.random()}`;
    const itemId = await createFeedItem(ctx, owner, { name, stockKg: 12 });
    await request(server())
      .post(api(`/inventory/feed-items/${itemId}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -12, reason: 'ADJUSTMENT' })
      .expect(201);

    const item = await getItem(itemId);
    expect(item.currentStock).toBe(0);
    expect(item.inStock).toBe(false);
    expect(item.archivedAt ?? null).toBeNull();

    const listed = await request(server())
      .get(
        api(
          `/inventory/feed-items?search=${encodeURIComponent(name)}&limit=100`,
        ),
      )
      .set(...auth(owner))
      .expect(200);
    expect(
      (listed.body.data as Array<{ id: string }>).some((i) => i.id === itemId),
    ).toBe(true);

    await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name: `E2E-M28 Drained Mixer ${Date.now()}-${Math.random()}`,
        items: [{ feedItemId: itemId, amountKg: 3 }],
      })
      .expect(201);
  });

  it('finalizing a concentrate creates a zero-stock FeedItem that stays in sync with the recipe', async () => {
    const a = await createFeedItem(ctx, owner, {
      name: `E2E-M28 Base A ${Date.now()}-${Math.random()}`,
      pricePerKg: 10,
      cpPct: 10,
      stockKg: 100,
    });
    const b = await createFeedItem(ctx, owner, {
      name: `E2E-M28 Base B ${Date.now()}-${Math.random()}`,
      pricePerKg: 30,
      cpPct: 40,
      stockKg: 100,
    });
    const mixer = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name: `E2E-M28 Promoted ${Date.now()}-${Math.random()}`,
        items: [{ feedItemId: a, amountKg: 10 }],
      })
      .expect(201);
    const mixerId = mixer.body.data.id as string;

    const finalized = await request(server())
      .post(api(`/feed/concentrations/${mixerId}/finalize`))
      .set(...auth(owner))
      .send({})
      .expect(201);
    const promoted = finalized.body.data.feed_item;
    expect(promoted.source_concentration_id).toBe(mixerId);

    const created = await getItem(promoted.id);
    expect(created.sourceConcentrationId).toBe(mixerId);
    expect(created.feedClass).toBe('CONCENTRATE');
    expect(created.currentStock).toBe(10); // the prepared batch (10 kg) counts (defect 2)
    expect(created.preparedStockKg).toBe(10);
    expect(created.effectivePricePerKg).toBe(10);
    expect(created.nutrition.cpPct).toBe(10);

    // Edit the recipe with a plain PATCH (no re-finalize): the item follows.
    await request(server())
      .patch(api(`/feed/concentrations/${mixerId}`))
      .set(...auth(owner))
      .send({
        items: [
          { feedItemId: a, amountKg: 10 },
          { feedItemId: b, amountKg: 10 },
        ],
      })
      .expect(200);
    const synced = await getItem(promoted.id);
    expect(synced.effectivePricePerKg).toBe(20); // (10x10 + 10x30) / 20
    expect(synced.nutrition.cpPct).toBeGreaterThan(10);
    expect(synced.nutritionProfileId).not.toBe(created.nutritionProfileId);

    // Re-finalizing reuses the same item (upsert, never a second row).
    const again = await request(server())
      .post(api(`/feed/concentrations/${mixerId}/finalize`))
      .set(...auth(owner))
      .send({})
      .expect(201);
    expect(again.body.data.feed_item.id).toBe(promoted.id);
  });

  it('a promoted concentrate item reports its prepared-batch stock (item, list, formulation), and zero after the batch is deleted', async () => {
    const base = await createFeedItem(ctx, owner, {
      name: `E2E-M28 Prep Base ${Date.now()}-${Math.random()}`,
      pricePerKg: 10,
      stockKg: 100,
    });
    const mixer = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name: `E2E-M28 Prep Mix ${Date.now()}-${Math.random()}`,
        items: [{ feedItemId: base, amountKg: 20 }],
      })
      .expect(201);
    const mixerId = mixer.body.data.id as string;
    const finalized = await request(server())
      .post(api(`/feed/concentrations/${mixerId}/finalize`))
      .set(...auth(owner))
      .send({})
      .expect(201);
    const itemId = finalized.body.data.feed_item.id as string;
    const stockId = finalized.body.data.stock.id as string;
    const kg = finalized.body.data.stock.current_stock_kg as number;
    expect(kg).toBeGreaterThan(0);

    const check = (row: {
      currentStock: number;
      inStock: boolean;
      preparedStockKg: number | null;
      kgEquivalent: number | null;
      stockStatus: string;
    }) => {
      expect(row.inStock).toBe(true);
      expect(row.preparedStockKg).toBeCloseTo(kg, 4);
      expect(row.currentStock).toBeCloseTo(kg, 4);
      expect(row.kgEquivalent).toBeCloseTo(kg, 4);
    };
    check(await getItem(itemId));
    const list = await request(server())
      .get(api('/inventory/feed-items'))
      .query({ search: 'E2E-M28 Prep Mix', limit: 100 })
      .set(...auth(owner))
      .expect(200);
    check(
      (list.body.data as Array<{ id: string }>).find(
        (r) => r.id === itemId,
      ) as never,
    );
    const form = await request(server())
      .get(api('/inventory/feed-items/formulation'))
      .query({ search: 'E2E-M28 Prep Mix' })
      .set(...auth(owner))
      .expect(200);
    check(
      (form.body.data as Array<{ id: string }>).find(
        (r) => r.id === itemId,
      ) as never,
    );
    // A normal item stays null.
    expect((await getItem(base)).preparedStockKg).toBeNull();

    await request(server())
      .delete(api(`/feed/stock/${stockId}`))
      .set(...auth(owner))
      .expect(200);
    const after = await getItem(itemId);
    expect(after.currentStock).toBe(0);
    expect(after.inStock).toBe(false);
    expect(after.preparedStockKg).toBe(0);
  });

  describe('formulation list is paginated, searchable and never silently truncated', () => {
    let throwaway: ThrowawayOwner;
    let concentrateName: string;
    const FILLER = 520;

    beforeAll(async () => {
      throwaway = await createThrowawayOwner(ctx, prisma, 'E2E M28 Large');
      const any = await prisma.feedItem.findFirstOrThrow({
        where: { farmId: throwaway.farmId },
      });
      // 520 FORAGE rows sort before every CONCENTRATE row, pushing the concentrates past the old cap.
      await prisma.feedItem.createMany({
        data: Array.from({ length: FILLER }, (_, i) => ({
          farmId: throwaway.farmId,
          name: `Filler ${String(i).padStart(4, '0')}`,
          feedClass: 'FORAGE' as const,
          nutritionProfileId: any.nutritionProfileId,
          unitId: any.unitId,
          createdBy: throwaway.userId,
        })),
      });
      concentrateName = 'Zzz Late Concentrate Mix';
      await postFeedItem(ctx, throwaway.owner, {
        name: concentrateName,
        feedClass: 'CONCENTRATE',
      });
    }, 60_000);

    afterAll(async () => {
      await deleteThrowawayOwner(prisma, throwaway);
    });

    const page = async (q: Record<string, string | number>) =>
      (
        await request(server())
          .get(api('/inventory/feed-items/formulation'))
          .query(q)
          .set(...auth(throwaway.owner))
          .expect(200)
      ).body as {
        data: Array<{ id: string; name: string }>;
        meta: { hasNextPage: boolean; endCursor: string | null };
      };

    it('no params: first 500, and meta says more exists', async () => {
      const res = await page({});
      expect(res.data).toHaveLength(500);
      expect(res.meta.hasNextPage).toBe(true);
      expect(res.meta.endCursor).toBeTruthy();
    });

    it('search reaches a concentrate beyond the first page; feedClass filters', async () => {
      const res = await page({ search: 'zzz late' });
      expect(res.data.map((r) => r.name)).toEqual([concentrateName]);
      expect(res.meta.hasNextPage).toBe(false);
      const cls = await page({ feedClass: 'CONCENTRATE' });
      expect(cls.data.some((r) => r.name === concentrateName)).toBe(true);
      expect(cls.data.some((r) => r.name.startsWith('Filler'))).toBe(false);
    });

    it('cursor pages cover every item exactly once', async () => {
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const res = await page({ limit: 200, ...(cursor ? { cursor } : {}) });
        seen.push(...res.data.map((r) => r.id));
        cursor = res.meta.hasNextPage
          ? (res.meta.endCursor ?? undefined)
          : undefined;
        pages += 1;
      } while (cursor && pages < 20);
      const total = await prisma.feedItem.count({
        where: { farmId: throwaway.farmId, deletedAt: null },
      });
      expect(seen).toHaveLength(total);
      expect(new Set(seen).size).toBe(total);
      expect(pages).toBeGreaterThan(1);
    });

    it('rejects an out-of-range limit', async () => {
      await request(server())
        .get(api('/inventory/feed-items/formulation'))
        .query({ limit: 501 })
        .set(...auth(throwaway.owner))
        .expect(400);
    });
  });

  describe('new farms get the starter catalogue as zero-stock items', () => {
    let throwaway: ThrowawayOwner;

    beforeAll(async () => {
      throwaway = await createThrowawayOwner(ctx, prisma, 'E2E M28 Starter');
    }, 30_000);

    afterAll(async () => {
      await deleteThrowawayOwner(prisma, throwaway);
    });

    it('the formulation list returns a user-made zero-stock item with nutrition and effective price', async () => {
      const made = await postFeedItem(ctx, throwaway.owner, {
        name: 'E2E M28 Zero Formulation',
        pricePerKg: 10,
        cpPct: 20,
      });
      const res = await request(server())
        .get(api('/inventory/feed-items/formulation'))
        .set(...auth(throwaway.owner))
        .expect(200);
      const row = (
        res.body.data as Array<{
          id: string;
          currentStock: number;
          effectivePricePerKg: number;
          nutrition: { cpPct: number };
        }>
      ).find((r) => r.id === made.body.data.id);
      expect(row).toMatchObject({ currentStock: 0, effectivePricePerKg: 10 });
      expect(row?.nutrition.cpPct).toBe(20);
    });

    it('lists every starter item, zero stock, with nutrition and a seeded price', async () => {
      const res = await request(server())
        .get(api('/inventory/feed-items/formulation'))
        .set(...auth(throwaway.owner))
        .expect(200);
      const rows = res.body.data as Array<{
        name: string;
        currentStock: number;
        effectivePricePerKg: number;
        nutrition: { dmPct: number };
      }>;
      expect(rows.length).toBeGreaterThanOrEqual(STARTER_FEED_CATALOGUE.length);
      // (a sibling test in this block adds one more zero-stock item)
      expect(rows.every((r) => r.currentStock === 0)).toBe(true);
      expect(rows.every((r) => r.effectivePricePerKg > 0)).toBe(true);
      expect(rows.every((r) => r.nutrition.dmPct > 0)).toBe(true);
      const napier = rows.find((r) => /napier/i.test(r.name));
      expect(napier).toBeDefined();
    });
  });
});
