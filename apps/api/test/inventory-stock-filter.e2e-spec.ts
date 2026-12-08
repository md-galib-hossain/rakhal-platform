import request from 'supertest';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

/**
 * Stock-status list filter (T-20261208-galib-04): `?stock=out|low|adequate` on
 *   GET /inventory/medicines
 *   GET /inventory/feed-items
 *   GET /inventory/equipment
 *
 * All three services derive the presented `stockStatus` from
 * `computeStockStatus(currentStock, lowStockThreshold)`. Medicine and
 * equipment mirror it as a column comparison via a Prisma field reference;
 * feed has no stock column — its presented stock is the SUM of its live
 * `FeedItemBatch` lots — so its filter is the aggregate-aware raw query in
 * `FeedItemService.stockStatusIds` (pinned below by the multi-lot case).
 * These specs pin that the filtered rows match the badges the UI already
 * shows, that the filter composes with `search`, and that cursor pagination
 * still works under it.
 *
 * Requires the dev stack up + `pnpm seed`. Creates its own rows (unique per
 * run) and archives them afterwards; the dev DB is shared with the device
 * tests, so never assert on global counts.
 */
describe('Inventory stock-status filter (e2e)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const run = Date.now();
  const runId = `E2E-STK-${run}`;

  /** Stock buckets exercised for every model: threshold 5 → out 0 / low 3 / adequate 10. */
  const THRESHOLD = 5;
  const BUCKETS = [
    { stock: 'out', currentStock: 0 },
    { stock: 'low', currentStock: 3 },
    { stock: 'adequate', currentStock: 10 },
  ] as const;

  async function createMedicine(currentStock: number, variant = '') {
    const res = await request(server())
      .post(api('/inventory/medicines'))
      .set(...auth(owner))
      .send({
        name: `${runId}-med-${currentStock}${variant}`,
        type: 'LIQUID',
        category: 'ANTIBIOTIC',
        unitId: 'unit_ml',
        currentStock,
        lowStockThreshold: THRESHOLD,
        costPerUnit: 5,
        purchaseDate: new Date().toISOString(),
        expiryDate: new Date(Date.now() + 90 * 86_400_000).toISOString(),
      })
      .expect(201);
    return res.body.data as { id: string; stockStatus: string };
  }

  async function createFeedItem(currentStock: number, variant = '') {
    const ingredient = await request(server())
      .post(api('/feed/ingredients/custom'))
      .set(...auth(owner))
      .send({
        name: `${runId}-ing-${currentStock}`,
        pricePerKg: 8,
        dmPct: 90,
      })
      .expect(201);
    const created = await request(server())
      .post(api('/inventory/feed-items'))
      .set(...auth(owner))
      .send({
        name: `${runId}-feed-${currentStock}${variant}`,
        feedClass: 'CONCENTRATE',
        ingredientId: ingredient.body.data.id,
        unitId: 'unit_kg',
        currentStock,
        lowStockThreshold: THRESHOLD,
        costPerUnit: 8,
        purchaseDate: new Date().toISOString(),
      })
      .expect(201);
    return created.body.data as { id: string; stockStatus: string };
  }

  async function createEquipment(currentStock: number) {
    const created = await request(server())
      .post(api('/inventory/equipment'))
      .set(...auth(owner))
      .send({
        name: `${runId}-equip-${currentStock}`,
        type: 'TOOL',
        currentStock,
        lowStockThreshold: THRESHOLD,
        costPerUnit: 100,
        purchaseDate: new Date().toISOString(),
      })
      .expect(201);
    return created.body.data as { id: string; stockStatus: string };
  }

  /**
   * Lists one model filtered by `stock` + search pinned to this run, and
   * asserts the rows in the bucket exactly (the other rows this spec created
   * match the same search term, so a wrong bucket assignment fails loudly).
   */
  function expectBucket(
    route: string,
    bucket: string,
    wantedIds: string[],
  ): Promise<unknown> {
    return request(server())
      .get(api(`${route}?stock=${bucket}&search=${runId}&limit=100`))
      .set(...auth(owner))
      .expect(200)
      .then((res) => {
        // Envelope: `{ success, data: items, meta }` (cursor-page contract).
        const items = res.body.data as { id: string; stockStatus: string }[];
        expect(items.map((r) => r.id)).toEqual(wantedIds);
        for (const row of items) {
          expect(row.stockStatus).toBe(bucket);
        }
      });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
  }, 30_000);

  afterAll(async () => {
    // Archive the rows this spec created (soft delete is the only exposed
    // removal). 404 is tolerated so cleanup finishes even if a test above
    // failed mid-way (jest reports the real failure first).
    const archive = async (url: string) => {
      await request(server())
        .patch(api(url))
        .set(...auth(owner))
        .expect((res) => expect([200, 404]).toContain(res.status));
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
      const medicineIds = await idList(
        `/inventory/medicines?search=${runId}&limit=100`,
      );
      for (const id of medicineIds)
        await archive(`/inventory/medicines/${id}/archive`);
      const feedIds = await idList(
        `/inventory/feed-items?search=${runId}&limit=100`,
      );
      for (const id of feedIds)
        await archive(`/inventory/feed-items/${id}/archive`);
      const equipIds = await idList(
        `/inventory/equipment?search=${runId}&limit=100`,
      );
      for (const id of equipIds)
        await archive(`/inventory/equipment/${id}/archive`);
    } finally {
      await ctx.app.close();
    }
  });

  it.each([
    ['/inventory/medicines', 'medicine', createMedicine],
    ['/inventory/feed-items', 'feed', createFeedItem],
    ['/inventory/equipment', 'equipment', createEquipment],
  ] as const)(
    '%s: ?stock= selects exactly the rows computeStockStatus puts in that bucket',
    async (route, _label, create) => {
      const created: Record<string, { id: string; stockStatus: string }[]> = {};
      for (const bucket of BUCKETS) {
        created[bucket.stock] = [
          // One row per bucket per model; each row's presented stockStatus
          // must already agree with the bucket it was built for.
          await create(bucket.currentStock),
        ];
        expect(created[bucket.stock][0].stockStatus).toBe(bucket.stock);
      }

      for (const bucket of BUCKETS) {
        await expectBucket(
          route,
          bucket.stock,
          created[bucket.stock].map((r) => r.id),
        );
      }
    },
    45_000,
  );

  it.each([
    ['/inventory/medicines'],
    ['/inventory/feed-items'],
    ['/inventory/equipment'],
  ])('%s: ?stock composes with search', async (route) => {
    // search pinned to this run + one bucket → only that run's row, not the
    // other two rows created above that also match the search term.
    const res = await request(server())
      .get(api(`${route}?stock=low&search=${runId}&limit=100`))
      .set(...auth(owner))
      .expect(200);
    const items = (res.body.data ?? []) as {
      id: string;
      name: string;
      stockStatus: string;
    }[];
    expect(items).toHaveLength(1);
    // The row is the run's low-bucket row (built with currentStock 3).
    expect(items[0].stockStatus).toBe('low');
    expect(items[0].name).toContain('-3');
  });

  it('feed-items: ?stock buckets follow the SUM of live lots, not one lot', async () => {
    // Two lots, 0 + 3 → presented total 3 with threshold 5 → 'low'. A filter
    // that looked at a single lot (e.g. `batches: { none: { currentStock:
    // { gt: 0 } } }`) would call the item 'out'; the aggregate must win.
    const item = await createFeedItem(0, '-lots');
    await request(server())
      .post(api(`/inventory/feed-items/${item.id}/batches`))
      .set(...auth(owner))
      .send({
        currentStock: 3,
        costPerUnit: 8,
        purchaseDate: new Date().toISOString(),
      })
      .expect(201);

    const res = await request(server())
      .get(
        api(
          `/inventory/feed-items?stock=low&search=${runId}-feed-0-lots&limit=100`,
        ),
      )
      .set(...auth(owner))
      .expect(200);
    const items = (res.body.data ?? []) as {
      id: string;
      stockStatus: string;
      currentStock: number;
    }[];
    expect(items.map((r) => r.id)).toEqual([item.id]);
    expect(items[0].stockStatus).toBe('low');
    expect(items[0].currentStock).toBe(3);

    // And it is not in the 'out' bucket any more, despite lot #1 holding 0.
    const outPage = await request(server())
      .get(
        api(
          `/inventory/feed-items?stock=out&search=${runId}-feed-0-lots&limit=100`,
        ),
      )
      .set(...auth(owner))
      .expect(200);
    expect(
      ((outPage.body.data ?? []) as { id: string }[]).map((r) => r.id),
    ).toEqual([]);
  });

  it('medicines: ?stock composes with cursor pagination (walks a real cursor)', async () => {
    // A second adequate medicine → the adequate bucket holds two rows, enough
    // to prove the keyset still pages under the filter.
    await createMedicine(10, '-b');

    const page1 = await request(server())
      .get(api(`/inventory/medicines?stock=adequate&search=${runId}&limit=1`))
      .set(...auth(owner))
      .expect(200);
    // Envelope: `{ success, data: items, meta }` (cursor-page contract).
    const items = page1.body.data as { id: string; name: string }[];
    const meta = page1.body.meta as {
      hasNextPage: boolean;
      endCursor: string | null;
    };
    expect(items).toHaveLength(1);
    expect(meta.hasNextPage).toBe(true);
    expect(meta.endCursor).not.toBeNull();

    const page2 = await request(server())
      .get(
        api(
          `/inventory/medicines?stock=adequate&search=${runId}&limit=1&cursor=${meta.endCursor}`,
        ),
      )
      .set(...auth(owner))
      .expect(200);
    const page2Items = page2.body.data as {
      id: string;
      stockStatus: string;
    }[];
    expect(page2Items).toHaveLength(1);
    expect(page2Items[0].id).not.toBe(items[0].id);
    expect(page2Items[0].stockStatus).toBe('adequate');
    expect(page2.body.meta.hasNextPage).toBe(false);
  });

  it.each([
    ['/inventory/medicines'],
    ['/inventory/feed-items'],
    ['/inventory/equipment'],
  ])('%s: rejects an unknown stock value (validation)', async (route) => {
    await request(server())
      .get(api(`${route}?stock=half`))
      .set(...auth(owner))
      .expect(400);
  });
});
