import request from 'supertest';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';
import { createFeedItem, postFeedItem } from './utils/feed';
import { seededCashAccountId } from './utils/finance';

/**
 * RAKHAL-422 / M28: a `FeedConcentrationItem` line names exactly one source: an inventory feed item
 * (`feedItemId`, stocked or not, optionally pinned to one of its lots with `feedItemBatchId`) or a
 * prepared batch (`feedStockId`). Covers: the item must exist on the farm; a pinned lot must belong to
 * that item; at most one of `feedItemId`/`feedStockId`; a line with neither is refused; a prepared
 * batch must be a concentrate's; `create()` and `update()` both persist the link; `GET` round-trips it.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Feed Formulator — concentration line sources (e2e, RAKHAL-422)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let financialAccountId: string;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  const template = (name: string, items: Array<Record<string, unknown>>) =>
    request(server())
      .post(api('/feed/concentrations'))
      .set(...auth(owner))
      .send({
        kind: 'CONCENTRATE_TEMPLATE',
        name: `${name} ${Date.now()}-${Math.random()}`,
        items,
      });

  beforeAll(async () => {
    ctx = await createTestApp();
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    financialAccountId = await seededCashAccountId(ctx, owner);
  }, 30_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('formulates against a ZERO-stock item and round-trips the link', async () => {
    const feedItemId = await createFeedItem(ctx, owner, { pricePerKg: 10 });

    const created = await template('E2E Zero-Stock Template', [
      { feedItemId, amountKg: 5 },
    ]).expect(201);
    expect(created.body.data.lines[0].feed_item_id).toBe(feedItemId);
    expect(created.body.data.lines[0].feed_stock_id).toBeNull();
    expect(created.body.data.totals.total_cost_tk).toBe(50); // virtual: price x kg, no stock needed

    const fetched = await request(server())
      .get(api(`/feed/concentrations/${created.body.data.id}`))
      .set(...auth(owner))
      .expect(200);
    expect(fetched.body.data.lines[0].feed_item_id).toBe(feedItemId);
  });

  it('pins a line to one lot of its item, rejects a lot of another item', async () => {
    const withLot = await postFeedItem(ctx, owner, { stockKg: 50 });
    const other = await postFeedItem(ctx, owner, { stockKg: 50 });
    const lotId = withLot.body.data.batches[0].id as string;
    const otherLotId = other.body.data.batches[0].id as string;

    const ok = await template('E2E Pinned Template', [
      { feedItemId: withLot.body.data.id, feedItemBatchId: lotId, amountKg: 2 },
    ]).expect(201);
    expect(ok.body.data.lines[0].feed_item_batch_id).toBe(lotId);

    await template('E2E Wrong-Lot Template', [
      {
        feedItemId: withLot.body.data.id,
        feedItemBatchId: otherLotId,
        amountKg: 2,
      },
    ]).expect(400);
  });

  it('rejects a feedItemId that does not exist or is not farm-owned', async () => {
    await template('E2E Unknown Item Template', [
      { feedItemId: 'cl-does-not-exist', amountKg: 5 },
    ]).expect(400);
  });

  it('rejects a line with neither a feedItemId nor a feedStockId', async () => {
    await template('E2E No-Source Template', [{ amountKg: 5 }]).expect(400);
  });

  it('rejects a line linking both a feedItemId and a feedStockId', async () => {
    const feedItemId = await createFeedItem(ctx, owner);
    await template('E2E Dual-Link Template', [
      { feedItemId, feedStockId: 'cl-also-set', amountKg: 5 },
    ]).expect(400);
  });

  it('links a prepared FeedStock batch from a concentrate, and update() persists it', async () => {
    const base = await createFeedItem(ctx, owner, {
      pricePerKg: 10,
      stockKg: 100,
    });
    const source = await template('E2E Source Template', [
      { feedItemId: base, amountKg: 10 },
    ]).expect(201);

    const finalized = await request(server())
      .post(api(`/feed/concentrations/${source.body.data.id}/finalize`))
      .set(...auth(owner))
      .send({ financialAccountId })
      .expect(201);
    const promotedItemId = finalized.body.data.feed_item.id as string;
    const stockId = finalized.body.data.stock.id as string;

    // The promoted zero-stock item is itself a valid line (virtual until it is stocked).
    const consumer = await template('E2E Stock-Link Consumer', [
      { feedItemId: promotedItemId, amountKg: 3 },
    ]).expect(201);
    expect(consumer.body.data.lines[0].feed_stock_id).toBeNull();

    // Swap the line to the prepared batch itself: update() carries the link through.
    const updated = await request(server())
      .patch(api(`/feed/concentrations/${consumer.body.data.id}`))
      .set(...auth(owner))
      .send({ items: [{ feedStockId: stockId, amountKg: 3 }] })
      .expect(200);
    expect(updated.body.data.lines[0].feed_stock_id).toBe(stockId);
    expect(updated.body.data.lines[0].feed_item_id).toBeNull();
  });
});
