import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

/**
 * Manual stock-adjustment routes (T-20261208-galib-02):
 *   POST /inventory/feed-items/:id/adjust-stock
 *   POST /inventory/equipment/:id/adjust-stock
 *
 * Exposes the in-process `adjustStock` engines (RAKHAL-341/444) over HTTP, mirroring the
 * medicine route (`POST /inventory/medicines/:id/adjust-stock`). `PURCHASE`/`SALE` reasons are
 * rejected over HTTP (purchases post to Finance through /purchasing/purchases, sales are written
 * by SellInventoryUseCase) — the DTOs keep them valid for in-process callers.
 *
 * Requires the dev stack up + `pnpm seed`. Creates its own rows (unique per run) and archives
 * them afterwards; the dev DB is shared with the device tests, so never assert on global counts.
 */
describe('Inventory manual adjust-stock (e2e)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let worker: AuthedUser;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const run = Date.now();

  /** Create one custom ingredient + one feed item (the item REQUIRES the ingredient link). */
  async function createFeedItem(stock: number) {
    const ingredient = await request(server())
      .post(api('/feed/ingredients/custom'))
      .set(...auth(owner))
      .send({
        name: `E2E-ADJ-ING-${run}-${stock}`,
        pricePerKg: 8,
        dmPct: 90,
      })
      .expect(201);
    const created = await request(server())
      .post(api('/inventory/feed-items'))
      .set(...auth(owner))
      .send({
        name: `E2E-ADJ-FEED-${run}-${stock}`,
        feedClass: 'CONCENTRATE',
        ingredientId: ingredient.body.data.id,
        unitId: 'unit_kg',
        currentStock: stock,
        costPerUnit: 8,
        purchaseDate: new Date().toISOString(),
      })
      .expect(201);
    return created.body.data as {
      id: string;
      currentStock: number;
      unit: { symbol: string };
    };
  }

  async function createEquipment(stock: number) {
    const created = await request(server())
      .post(api('/inventory/equipment'))
      .set(...auth(owner))
      .send({
        name: `E2E-ADJ-EQUIP-${run}-${stock}`,
        type: 'TOOL',
        currentStock: stock,
        costPerUnit: 100,
        purchaseDate: new Date().toISOString(),
      })
      .expect(201);
    return created.body.data as { id: string; currentStock: number };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
  }, 30_000);

  afterAll(async () => {
    // Archive the rows this spec created (soft delete is the only exposed removal).
    // The e2e and device tests share one dev database — leave no live test rows behind.
    const archive = async (url: string) => {
      await request(server())
        .patch(api(url))
        .set(...auth(owner))
        .expect((res) => {
          // 200 on success; 404 is tolerated only so cleanup can finish even if a test above
          // failed mid-way (jest reports the real failure first).
          expect([200, 404]).toContain(res.status);
        });
    };
    const idList = async (url: string): Promise<string[]> => {
      const res = await request(server())
        .get(api(url))
        .set(...auth(owner))
        .expect(200);
      return (
        (res.body.data?.items ?? res.body.data ?? []) as { id: string }[]
      ).map((r) => r.id);
    };

    try {
      const feedIds = await idList(
        `/inventory/feed-items?search=E2E-ADJ-FEED-${run}&limit=100`,
      );
      for (const id of feedIds)
        await archive(`/inventory/feed-items/${id}/archive`);
      const equipIds = await idList(
        `/inventory/equipment?search=E2E-ADJ-EQUIP-${run}&limit=100`,
      );
      for (const id of equipIds)
        await archive(`/inventory/equipment/${id}/archive`);
    } finally {
      await ctx.app.close();
    }
  });

  it('feed: signed adjustments move stock and accept the manual reasons (+CORRECTION, -DISTRIBUTION)', async () => {
    const item = await createFeedItem(50);

    const up = await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 5, reason: 'CORRECTION', notes: 'e2e top-up' })
      .expect(201);
    expect(up.body.data.currentStock).toBe(55);

    const down = await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -2, reason: 'DISTRIBUTION' })
      .expect(201);
    expect(down.body.data.currentStock).toBe(53);
  });

  it('feed: rejects below-zero, zero delta, PURCHASE/SALE reasons and unknown ids', async () => {
    const item = await createFeedItem(10);

    await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -11, reason: 'ADJUSTMENT' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 0, reason: 'ADJUSTMENT' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 1, reason: 'PURCHASE' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -1, reason: 'SALE' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/feed-items/e2e-no-such-feed-item/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 1, reason: 'ADJUSTMENT' })
      .expect(404);
  });

  it('feed: 403s a worker (inventory.update is manager+)', async () => {
    const item = await createFeedItem(4);
    await request(server())
      .post(api(`/inventory/feed-items/${item.id}/adjust-stock`))
      .set(...auth(worker))
      .send({ adjustment: 1, reason: 'ADJUSTMENT' })
      .expect(403);
  });

  it('equipment: signed adjustments move stock (+ADJUSTMENT, -DISPOSED)', async () => {
    const item = await createEquipment(3);

    const up = await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 2, reason: 'ADJUSTMENT' })
      .expect(201);
    expect(up.body.data.currentStock).toBe(5);

    const down = await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -1, reason: 'DISPOSED', notes: 'e2e broken' })
      .expect(201);
    expect(down.body.data.currentStock).toBe(4);
  });

  it('equipment: rejects below-zero, zero delta, PURCHASE/SALE reasons; 403s a worker', async () => {
    const item = await createEquipment(2);

    await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -3, reason: 'DISPOSED' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 0, reason: 'CORRECTION' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: 1, reason: 'PURCHASE' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(owner))
      .send({ adjustment: -1, reason: 'SALE' })
      .expect(400);

    await request(server())
      .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
      .set(...auth(worker))
      .send({ adjustment: 1, reason: 'ADJUSTMENT' })
      .expect(403);
  });

  it('equipment: concurrent adjustments never lose one — exactly one wins the guard', async () => {
    const item = await createEquipment(10);
    const prisma = ctx.app.get(PrismaService);

    // Two over-drawing adjustments race the same row; each alone would fit
    // (10 ≥ 6). The old read-outside-the-transaction code would accept BOTH
    // (each read 10 and wrote the absolute 4, losing one audit movement).
    // The guarded update inside the transaction accepts exactly one
    // (-6 → 4) and rejects the other (4 < 6 → "Stock cannot go below zero").
    const statuses = await Promise.all(
      [-6, -6].map((adjustment) =>
        request(server())
          .post(api(`/inventory/equipment/${item.id}/adjust-stock`))
          .set(...auth(owner))
          .send({ adjustment, reason: 'DISPOSED' })
          .then((res) => res.status),
      ),
    );
    expect(statuses.sort()).toEqual([201, 400]);

    const row = await prisma.equipment.findUniqueOrThrow({
      where: { id: item.id },
    });
    expect(row.currentStock).toBe(4);
    // One race lost the guard, so exactly one audit movement exists for the pair.
    const movements = await prisma.equipmentStockMovement.findMany({
      where: { equipmentId: item.id },
    });
    expect(movements).toHaveLength(1);
    expect(movements[0].balanceAfter).toBe(4);
  });
});
