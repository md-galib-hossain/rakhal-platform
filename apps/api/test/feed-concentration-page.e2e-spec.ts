import request from 'supertest';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';
import { createFeedItem } from './utils/feed';

/**
 * T-20261221-galib-01 (mobile Feed Formulator): `GET /feed/concentrations/page` (cursor-paged, searchable twin of the
 * plain array list) and the `Idempotency-Key` on `POST /feed/concentrations/:id/finalize` (a repeat used to deduct stock
 * and create a second batch).
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Feed Formulator — paged concentration list and idempotent finalize (e2e)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let worker: AuthedUser;
  let feedItemId: string;
  const run = `PG${Date.now()}`;
  const ids: string[] = [];

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  const createTemplate = async (name: string, amountKg = 10) => {
    const res = await request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name,
        items: [{ feedItemId, amountKg }],
      })
      .expect(201);
    return res.body.data.id as string;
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
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
    feedItemId = await createFeedItem(ctx, owner, {
      name: `E2E ${run} base`,
      pricePerKg: 10,
      stockKg: 200,
    });
    for (const letter of ['A', 'B', 'C']) {
      ids.push(await createTemplate(`E2E ${run} Mix ${letter}`));
    }
  }, 60_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('pages newest first with a cursor and no overlap', async () => {
    const first = await request(server())
      .get(api(`/feed/concentrations/page?search=${run}&limit=2`))
      .set(...auth(owner))
      .expect(200);
    expect(first.body.data).toHaveLength(2);
    expect(first.body.meta.hasNextPage).toBe(true);
    // Newest first: C then B.
    expect(first.body.data.map((r: { name: string }) => r.name)).toEqual([
      `E2E ${run} Mix C`,
      `E2E ${run} Mix B`,
    ]);

    const second = await request(server())
      .get(
        api(
          `/feed/concentrations/page?search=${run}&limit=2&cursor=${encodeURIComponent(first.body.meta.endCursor)}`,
        ),
      )
      .set(...auth(owner))
      .expect(200);
    expect(second.body.data).toHaveLength(1);
    expect(second.body.data[0].name).toBe(`E2E ${run} Mix A`);
    expect(second.body.meta.hasNextPage).toBe(false);
    // Same row shape as the plain list: totals and cost are there.
    expect(second.body.data[0].totals.total_cost_tk).toBe(100);
    expect(second.body.data[0].kind).toBe('CONCENTRATE_TEMPLATE');
  });

  it('search is a case-insensitive substring match and kind narrows it', async () => {
    const hit = await request(server())
      .get(
        api(`/feed/concentrations/page?search=${run.toLowerCase()}%20mix%20b`),
      )
      .set(...auth(owner))
      .expect(200);
    expect(hit.body.data.map((r: { id: string }) => r.id)).toEqual([ids[1]]);

    const none = await request(server())
      .get(api(`/feed/concentrations/page?search=${run}&kind=FEED_MIXTURE`))
      .set(...auth(owner))
      .expect(200);
    expect(none.body.data).toEqual([]);
    expect(none.body.meta.hasNextPage).toBe(false);
  });

  it('is not read as a concentration id, and rejects a page size above 100', async () => {
    await request(server())
      .get(api('/feed/concentrations/page'))
      .set(...auth(owner))
      .expect(200);
    await request(server())
      .get(api('/feed/concentrations/page?limit=101'))
      .set(...auth(owner))
      .expect(400);
  });

  it('a worker (feed.read) can list it', async () => {
    const res = await request(server())
      .get(api(`/feed/concentrations/page?search=${run}&limit=1`))
      .set(...auth(worker))
      .expect(200);
    expect(res.body.data).toHaveLength(1);
  });

  it('finalize with an Idempotency-Key deducts stock once and replays the first answer', async () => {
    const id = ids[0];
    const before = await stockOf(feedItemId);
    const key = `finalize-${run}-0001`;

    const first = await request(server())
      .post(api(`/feed/concentrations/${id}/finalize`))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({})
      .expect(201);
    expect(first.headers['idempotency-replayed']).toBeUndefined();
    const afterFirst = await stockOf(feedItemId);
    expect(afterFirst).toBe(before - 10);

    const replay = await request(server())
      .post(api(`/feed/concentrations/${id}/finalize`))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({})
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body.data.stock.id).toBe(first.body.data.stock.id);
    expect(await stockOf(feedItemId)).toBe(afterFirst);
  });

  it('the same key with a different body is refused, a worker cannot finalize', async () => {
    const id = ids[1];
    const key = `finalize-${run}-0002`;
    await request(server())
      .post(api(`/feed/concentrations/${id}/finalize`))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({})
      .expect(201);
    await request(server())
      .post(api(`/feed/concentrations/${id}/finalize`))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({ batchQuantityKg: 5 })
      .expect(422);
    await request(server())
      .post(api(`/feed/concentrations/${ids[2]}/finalize`))
      .set(...auth(worker))
      .send({})
      .expect(403);
  });
  it('Feed Today (POST /feed/distributions) with an Idempotency-Key logs once and replays', async () => {
    const id = ids[0]; // finalized in the first finalize test, so it has a batch to feed from
    const key = `dist-${run}-0001`;
    const first = await request(server())
      .post(api('/feed/distributions'))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({ concentrationId: id })
      .expect(201);
    expect(first.headers['idempotency-replayed']).toBeUndefined();
    const replay = await request(server())
      .post(api('/feed/distributions'))
      .set(...auth(owner))
      .set('Idempotency-Key', key)
      .send({ concentrationId: id })
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);
  });
});
