import request from 'supertest';
import { AuthedUser, TestContext } from './e2e';

/**
 * M28 (inventory = single source of feed definitions): a feed is an inventory `FeedItem` with a required
 * nutrition profile and a reference price. Its existence is independent of stock, so recipes formulate
 * against zero-stock items; finalize / quick-feed still deduct real stock.
 */

export interface FeedItemOpts {
  name?: string;
  feedClass?: 'FORAGE' | 'CONCENTRATE' | 'MINERAL' | 'VITAMIN' | 'ADDITIVE';
  /** Reference price per kg (the item is created in kg). Default 5. */
  pricePerKg?: number;
  dmPct?: number;
  cpPct?: number;
  meMjPerKgDm?: number;
  /** Extra nutrition fields (ndfPct, fatPct, ...). */
  nutrition?: Record<string, number | string | null>;
  /** Opening stock in kg; omit/0 = a zero-stock item. */
  stockKg?: number;
  /** Cost per kg of the opening lot (defaults to `pricePerKg`). */
  lotCostPerKg?: number;
  extra?: Record<string, unknown>;
}

/** POST /inventory/feed-items — returns the raw supertest response (`body.data` = the item). */
export async function postFeedItem(
  ctx: TestContext,
  owner: AuthedUser,
  opts: FeedItemOpts = {},
): Promise<request.Response> {
  return request(ctx.app.getHttpServer())
    .post(`${ctx.prefix}/inventory/feed-items`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      name: opts.name ?? `E2E feed ${Date.now()}-${Math.random()}`,
      feedClass: opts.feedClass ?? 'CONCENTRATE',
      unitId: 'unit_kg',
      defaultCostPerUnit: opts.pricePerKg ?? 5,
      nutrition: {
        dmPct: opts.dmPct ?? 90,
        cpPct: opts.cpPct ?? 12,
        meMjPerKgDm: opts.meMjPerKgDm ?? 10,
        ...(opts.nutrition ?? {}),
      },
      ...(opts.stockKg
        ? {
            initialStock: opts.stockKg,
            costPerUnit: opts.lotCostPerKg ?? opts.pricePerKg ?? 5,
            purchaseDate: '2026-01-10T00:00:00.000Z',
          }
        : {}),
      ...(opts.extra ?? {}),
    })
    .expect(201);
}

/** Creates a feed item and returns its id. */
export async function createFeedItem(
  ctx: TestContext,
  owner: AuthedUser,
  opts: FeedItemOpts = {},
): Promise<string> {
  const res = await postFeedItem(ctx, owner, opts);
  return res.body.data.id as string;
}

/**
 * Puts `qtyKg` of stock on an existing item (a new lot, `POST /inventory/feed-items/:id/batches`).
 * `costPerKg` prices the lot (the finalized batch's cost comes from it). The item keeps its nutrition.
 */
export async function stockFeedItem(
  ctx: TestContext,
  owner: AuthedUser,
  feedItemId: string,
  opts: { qtyKg?: number; costPerKg?: number } = {},
): Promise<void> {
  await request(ctx.app.getHttpServer())
    .post(`${ctx.prefix}/inventory/feed-items/${feedItemId}/batches`)
    .set('Authorization', `Bearer ${owner.token}`)
    .send({
      currentStock: opts.qtyKg ?? 1000,
      costPerUnit: opts.costPerKg ?? 5,
      purchaseDate: '2026-01-10T00:00:00.000Z',
    })
    .expect(201);
}

/**
 * RAKHAL-425: a Total Mixed Ration needs at least one line using a concentrate-derived feed (a
 * promoted concentrate item or a prepared batch). This creates a minimal stocked base item, a
 * concentrate that uses it, finalizes it, and returns the promoted zero-stock `FeedItem` id. Splice
 * `{ feedItemId, amountKg: 0 }` onto a `FEED_MIXTURE` `items` array to satisfy the rule without
 * perturbing totals.
 */
export async function concentrateDerivedFeedItemId(
  ctx: TestContext,
  owner: AuthedUser,
): Promise<string> {
  const server = ctx.app.getHttpServer();
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const auth: [string, string] = ['Authorization', `Bearer ${owner.token}`];

  const baseId = await createFeedItem(ctx, owner, {
    name: `E2E RAKHAL-425 Base ${Date.now()}-${Math.random()}`,
    stockKg: 100,
    pricePerKg: 5,
  });
  const template = await request(server)
    .post(api('/feed/concentrations'))
    .set(...auth)
    .send({
      kind: 'CONCENTRATE_TEMPLATE',
      name: `E2E RAKHAL-425 Concentrate ${Date.now()}-${Math.random()}`,
      items: [{ feedItemId: baseId, amountKg: 1 }],
    })
    .expect(201);
  const finalized = await request(server)
    .post(api(`/feed/concentrations/${template.body.data.id}/finalize`))
    .set(...auth)
    .send({})
    .expect(201);
  return finalized.body.data.feed_item.id as string;
}
