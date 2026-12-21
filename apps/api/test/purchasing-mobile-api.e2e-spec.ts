import request from 'supertest';
import { PaymentMethod } from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  bearer,
  createTestApp,
  loginAs,
  TestContext,
} from './utils/e2e';

/**
 * Purchasing routes the mobile screen relies on (T-20261221-galib-02): `Idempotency-Key` on the three
 * money writes, `search` + joined names on the lists, derived payment state on expense rows, the
 * per-payable payment history and the detailed purchase read. Requires the dev stack up + `pnpm seed`.
 */
describe('Purchasing — mobile API additions (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let worker: AuthedUser;

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const run = `E2E-MOB-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const expenseIds: string[] = [];
  const purchaseIds: string[] = [];
  const supplierIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
  }, 30_000);

  afterAll(async () => {
    const payables = await prisma.payable.findMany({
      where: {
        OR: [
          { expenseId: { in: expenseIds } },
          { purchaseId: { in: purchaseIds } },
        ],
      },
      select: { id: true },
    });
    const payableIds = payables.map((p) => p.id);
    const allocations = await prisma.paymentAllocation.findMany({
      where: { payableId: { in: payableIds } },
      select: { paymentId: true },
    });
    const paymentIds = allocations.map((a) => a.paymentId);
    const sourceIds = [...expenseIds, ...purchaseIds, ...paymentIds];
    const txns = await prisma.journalTransaction.findMany({
      where: { farmId: owner.farmId, sourceId: { in: sourceIds } },
      select: { id: true },
    });
    const txnIds = txns.map((t) => t.id);
    await prisma.paymentAllocation
      .deleteMany({ where: { payableId: { in: payableIds } } })
      .catch(() => undefined);
    await prisma.financePayment
      .deleteMany({ where: { id: { in: paymentIds } } })
      .catch(() => undefined);
    await prisma.journalEntry
      .deleteMany({ where: { journalTransactionId: { in: txnIds } } })
      .catch(() => undefined);
    await prisma.journalTransaction
      .deleteMany({ where: { id: { in: txnIds } } })
      .catch(() => undefined);
    await prisma.payable
      .deleteMany({ where: { id: { in: payableIds } } })
      .catch(() => undefined);
    await prisma.expense
      .deleteMany({ where: { id: { in: expenseIds } } })
      .catch(() => undefined);
    await prisma.idempotencyKey
      .deleteMany({ where: { key: { startsWith: run } } })
      .catch(() => undefined);
    await prisma.supplier
      .deleteMany({ where: { id: { in: supplierIds } } })
      .catch(() => undefined);
    await ctx.app.close();
  });

  it('an expense on credit carries its derived payment state and supplier, is searchable, and a repeat with the same key does not double-post', async () => {
    const supplier = await prisma.supplier.create({
      data: { farmId: owner.farmId, name: `${run} Supplier` },
    });
    supplierIds.push(supplier.id);
    const key = `${run}-expense`;
    const body = {
      category: 'OTHER',
      description: `${run} generator diesel`,
      amount: 800,
      expenseDate: new Date().toISOString(),
      supplierId: supplier.id,
    };

    const first = await request(server())
      .post(api('/purchasing/expenses'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const created = (first.body as { data: { id: string } }).data;
    expenseIds.push(created.id);

    const replay = await request(server())
      .post(api('/purchasing/expenses'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect((replay.body as { data: { id: string } }).data.id).toBe(created.id);
    expect(
      await prisma.expense.count({ where: { description: body.description } }),
    ).toBe(1);

    // Same key, different body: refused, never the first response.
    await request(server())
      .post(api('/purchasing/expenses'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send({ ...body, amount: 900 })
      .expect(422);

    const list = await request(server())
      .get(api(`/purchasing/expenses?search=${run}&limit=10`))
      .set(...bearer(owner))
      .expect(200);
    const rows = (
      list.body as {
        data: {
          id: string;
          supplierName: string;
          payableId: string;
          paymentStatus: string;
          outstanding: string;
          paidAmount: string;
        }[];
      }
    ).data;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: created.id,
      supplierName: `${run} Supplier`,
      paymentStatus: 'UNPAID',
      outstanding: '800.00',
      paidAmount: '0.00',
    });
    expect(rows[0]?.payableId).toBeTruthy();

    const detail = await request(server())
      .get(api(`/purchasing/expenses/${created.id}`))
      .set(...bearer(owner))
      .expect(200);
    expect(
      (detail.body as { data: { paymentStatus: string } }).data.paymentStatus,
    ).toBe('UNPAID');
  });

  it('paying a payable twice with one key pays once; the history route lists the payment', async () => {
    const found = await prisma.expense.findFirstOrThrow({
      where: { id: { in: expenseIds } },
      include: { payable: true },
    });
    const payableId = found.payable!.id;
    const key = `${run}-pay`;
    const body = {
      amount: 300,
      method: PaymentMethod.CASH,
      transactionDate: new Date().toISOString(),
      referenceNumber: `${run}-ref`,
    };

    const first = await request(server())
      .post(api(`/purchasing/payables/${payableId}/payments`))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const replay = await request(server())
      .post(api(`/purchasing/payables/${payableId}/payments`))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    type PayBody = { data: { payment: { id: string } } };
    expect((replay.body as PayBody).data.payment.id).toBe(
      (first.body as PayBody).data.payment.id,
    );

    const history = await request(server())
      .get(api(`/purchasing/payables/${payableId}/payments`))
      .set(...bearer(owner))
      .expect(200);
    const rows = (
      history.body as {
        data: { amount: string; method: string; referenceNumber: string }[];
      }
    ).data;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: '300',
      method: 'CASH',
      referenceNumber: `${run}-ref`,
    });

    const after = await request(server())
      .get(api(`/purchasing/expenses?search=${run}&limit=10`))
      .set(...bearer(owner))
      .expect(200);
    expect(
      (
        after.body as {
          data: { paymentStatus: string; outstanding: string }[];
        }
      ).data[0],
    ).toMatchObject({ paymentStatus: 'PARTIALLY_PAID', outstanding: '500.00' });

    // Over-paying is refused and leaves no history row behind.
    await request(server())
      .post(api(`/purchasing/payables/${payableId}/payments`))
      .set(...bearer(owner))
      .send({ ...body, amount: 600 })
      .expect(400);
    const again = await request(server())
      .get(api(`/purchasing/payables/${payableId}/payments`))
      .set(...bearer(owner))
      .expect(200);
    expect((again.body as { data: unknown[] }).data).toHaveLength(1);
  });

  it('a purchase is created once per key, searchable by supplier, and its detail names the items', async () => {
    const supplier = await prisma.supplier.create({
      data: { farmId: owner.farmId, name: `${run} Feed Co` },
    });
    supplierIds.push(supplier.id);
    const key = `${run}-purchase`;
    const body = {
      supplierId: supplier.id,
      purchaseDate: new Date().toISOString(),
      lines: [
        {
          newItem: { kind: 'EQUIPMENT', name: `${run} Bucket` },
          quantity: 2,
          unitCost: 50,
        },
      ],
    };
    const first = await request(server())
      .post(api('/purchasing/purchases'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const purchase = (first.body as { data: { id: string } }).data;
    purchaseIds.push(purchase.id);
    const replay = await request(server())
      .post(api('/purchasing/purchases'))
      .set(...bearer(owner))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect((replay.body as { data: { id: string } }).data.id).toBe(purchase.id);

    const list = await request(server())
      .get(api(`/purchasing/purchases?search=${run}%20Feed&limit=10`))
      .set(...bearer(owner))
      .expect(200);
    const rows = (list.body as { data: { id: string; supplierName: string }[] })
      .data;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: purchase.id,
      supplierName: `${run} Feed Co`,
    });

    const detail = await request(server())
      .get(api(`/purchasing/purchases/${purchase.id}`))
      .set(...bearer(owner))
      .expect(200);
    const d = (
      detail.body as {
        data: {
          supplierName: string;
          lines: { itemKind: string; itemName: string }[];
        };
      }
    ).data;
    expect(d.supplierName).toBe(`${run} Feed Co`);
    expect(d.lines[0]).toMatchObject({
      itemKind: 'EQUIPMENT',
      itemName: `${run} Bucket`,
    });

    // Void it (destocks the new item) so the dev farm keeps no live stock from this run.
    await request(server())
      .post(api(`/purchasing/purchases/${purchase.id}/void`))
      .set(...bearer(owner))
      .expect(201);
  });

  it('a worker (no purchasing permission) cannot read the history or pay', async () => {
    const found = await prisma.expense.findFirstOrThrow({
      where: { id: { in: expenseIds } },
      include: { payable: true },
    });
    const id = found.payable!.id;
    await request(server())
      .get(api(`/purchasing/payables/${id}/payments`))
      .set(...bearer(worker))
      .expect(403);
    await request(server())
      .post(api(`/purchasing/payables/${id}/payments`))
      .set(...bearer(worker))
      .send({
        amount: 1,
        method: 'CASH',
        transactionDate: new Date().toISOString(),
      })
      .expect(403);
  });
});
