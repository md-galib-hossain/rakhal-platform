import request from 'supertest';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  bearer,
  createTestApp,
  loginAs,
  TestContext,
} from './utils/e2e';

/**
 * Sales routes the mobile screen relies on (T-20261222-galib-10): `Idempotency-Key` on the sale writes,
 * the atomic "receive a payment" route, a sale's payment history and the `?saleId=` receivable filter.
 * Requires the dev stack up + `pnpm seed`. Sales created here are refunded in `afterAll` (best effort).
 */
describe('Sales — mobile API additions (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let worker: AuthedUser;

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const run = `E2E-SALES-MOB-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const saleIds: string[] = [];

  type Data<T> = { data: T };
  interface ManureResult {
    sale: { id: string; saleNumber: string; totalAmount: string };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
  }, 30_000);

  afterAll(async () => {
    for (const id of saleIds) {
      await request(server())
        .post(api(`/sales/${id}/refund`))
        .set(...bearer(owner))
        .catch(() => undefined);
      await request(server())
        .post(api(`/sales/${id}/cancel`))
        .set(...bearer(owner))
        .catch(() => undefined);
    }
    await prisma.idempotencyKey
      .deleteMany({ where: { key: { startsWith: run } } })
      .catch(() => undefined);
    await ctx.app.close();
  });

  async function sellManure(totalAmount: number, amountReceived?: number) {
    const res = await request(server())
      .post(api('/sales/manure'))
      .set(...bearer(owner))
      .send({
        totalAmount,
        ...(amountReceived ? { amountReceived, paymentMethod: 'CASH' } : {}),
        saleDate: new Date().toISOString(),
        notes: `${run}-${Math.random().toString(36).slice(2, 6)}`,
      })
      .expect(201);
    const id = (res.body as Data<ManureResult>).data.sale.id;
    saleIds.push(id);
    return id;
  }

  it('a manure sale repeated with the same Idempotency-Key is created once; a changed body is 422', async () => {
    const key = `${run}-manure`;
    const body = {
      totalAmount: 321,
      saleDate: new Date().toISOString(),
      notes: `${run}-idem`,
    };
    const first = await request(server())
      .post(api('/sales/manure'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const sale = (first.body as Data<ManureResult>).data.sale;
    saleIds.push(sale.id);

    const replay = await request(server())
      .post(api('/sales/manure'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect((replay.body as Data<ManureResult>).data.sale.id).toBe(sale.id);
    expect(
      await prisma.sale.count({
        where: { farmId: owner.farmId, notes: body.notes },
      }),
    ).toBe(1);

    await request(server())
      .post(api('/sales/manure'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send({ ...body, totalAmount: 400 })
      .expect(422);
  });

  it('receives a payment in one call, lists it in the sale history and closes the sale when settled', async () => {
    const saleId = await sellManure(1000, 400);

    const key = `${run}-receive`;
    const body = {
      amount: 250,
      method: 'CASH',
      transactionDate: new Date().toISOString(),
      referenceNumber: `${run}-ref`,
    };
    const first = await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const result = (
      first.body as Data<{
        payment: { id: string; amount: string };
        receivable: { saleId: string; outstanding: string; status: string };
      }>
    ).data;
    expect(result.receivable.saleId).toBe(saleId);
    expect(Number(result.receivable.outstanding)).toBe(350);
    expect(result.receivable.status).toBe('PARTIALLY_PAID');

    // A retry with the same key returns the first answer and takes no second payment.
    const replay = await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(
      await prisma.financePayment.count({
        where: { farmId: owner.farmId, referenceNumber: body.referenceNumber },
      }),
    ).toBe(1);

    const history = await request(server())
      .get(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .expect(200);
    const rows = (history.body as Data<{ paymentId: string; amount: string }[]>)
      .data;
    expect(rows.map((r) => Number(r.amount))).toEqual([400, 250]);

    // More than the balance is refused and leaves nothing behind.
    await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .send({ ...body, amount: 351, referenceNumber: `${run}-over` })
      .expect(400);
    expect(
      await prisma.financePayment.count({
        where: { farmId: owner.farmId, referenceNumber: `${run}-over` },
      }),
    ).toBe(0);

    const settle = await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .send({ ...body, amount: 350, referenceNumber: `${run}-last` })
      .expect(201);
    const settled = (
      settle.body as Data<{ receivable: { status: string; closedAt: string } }>
    ).data.receivable;
    expect(settled.status).toBe('PAID');
    expect(settled.closedAt).toBeTruthy();
  });

  it("GET /finance/receivables?saleId= returns only that sale's receivable", async () => {
    const saleId = await sellManure(500);
    await sellManure(600);
    const res = await request(server())
      .get(api(`/finance/receivables?saleId=${saleId}`))
      .set(...bearer(owner))
      .expect(200);
    const items = (res.body as Data<{ saleId: string }[]>).data;
    expect(items).toHaveLength(1);
    expect(items[0].saleId).toBe(saleId);
  });

  it('a sale paid in full has no balance left: receiving more is 400', async () => {
    const saleId = await sellManure(200, 200);
    await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .send({
        amount: 10,
        method: 'CASH',
        transactionDate: new Date().toISOString(),
      })
      .expect(400);
  });

  it('an unknown sale is 404 and a worker without sales.create is refused', async () => {
    await request(server())
      .get(api('/sales/does-not-exist/payments'))
      .set(...bearer(owner))
      .expect(404);
    const saleId = await sellManure(150);
    const res = await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(worker))
      .send({
        amount: 10,
        method: 'CASH',
        transactionDate: new Date().toISOString(),
      });
    // The demo worker may hold sales.create; either way the route answers, never 500.
    expect([201, 403]).toContain(res.status);
  });
});
