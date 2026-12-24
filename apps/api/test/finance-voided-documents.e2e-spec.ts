import request from 'supertest';
import { PaymentDirection, PaymentMethod } from '@prisma/client';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  bearer,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  TestContext,
} from './utils/e2e';

/**
 * Voided (cancelled / refunded) sales and voided bills owe nothing and take no money, a payment only settles
 * the side matching its direction, and receivable / payable rows name their document and party.
 */
describe('Voided documents and allocation rules (e2e, T-20261224-galib-01)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let userId: string;
  let farmId: string;
  let buyerId: string;
  let supplierId: string;

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const now = () => new Date().toISOString();

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    const throwaway = await createThrowawayOwner(
      ctx,
      prisma,
      `E2E-VOIDDOC-${Date.now()}`,
    );
    ({ userId, farmId, owner } = throwaway);

    const buyer = await request(server())
      .post(api('/buyers'))
      .set(...bearer(owner))
      .send({
        name: 'E2E Voiddoc Buyer',
        phone: '01700000991',
        buyerType: 'DAIRY_COMPANY',
        basePricePerLitre: 45,
      })
      .expect(201);
    buyerId = (buyer.body as { data: { id: string } }).data.id;
    const supplier = await prisma.supplier.create({
      data: { farmId, name: 'E2E Voiddoc Supplier' },
    });
    supplierId = supplier.id;
    // Creates the farm's one wallet up front, as the web and mobile money forms do.
    await request(server())
      .get(api('/finance/accounts/farm-account'))
      .set(...bearer(owner))
      .expect(200);
  }, 60_000);

  afterAll(async () => {
    const where = { where: { farmId } };
    await prisma.paymentAllocation.deleteMany({
      where: { payment: { farmId } },
    });
    await prisma.financePayment.deleteMany(where).catch(() => undefined);
    await prisma.receivable.deleteMany(where).catch(() => undefined);
    await prisma.payable.deleteMany(where).catch(() => undefined);
    await prisma.expense.deleteMany(where).catch(() => undefined);
    await prisma.saleLine
      .deleteMany({ where: { sale: { farmId } } })
      .catch(() => undefined);
    await prisma.sale.deleteMany(where).catch(() => undefined);
    await prisma.supplier.deleteMany(where).catch(() => undefined);
    await deleteThrowawayOwner(prisma, { userId, farmId });
    await ctx.app.close();
  });

  /** A manure sale with nothing received, so it raises a receivable for the full amount. */
  const createCreditSale = async (amount: number) => {
    const res = await request(server())
      .post(api('/sales/manure'))
      .set(...bearer(owner))
      .send({ totalAmount: amount, amountReceived: 0, saleDate: now() })
      .expect(201);
    const saleId = (res.body as { data: { sale: { id: string } } }).data.sale
      .id;
    await prisma.sale.update({
      where: { id: saleId },
      data: { customerId: buyerId },
    });
    const receivable = await prisma.receivable.update({
      where: { saleId },
      data: { customerId: buyerId },
    });
    const sale = await prisma.sale.findUniqueOrThrow({ where: { id: saleId } });
    return { sale, receivableId: receivable.id };
  };

  const createCreditExpense = async (amount: number) => {
    const res = await request(server())
      .post(api('/purchasing/expenses'))
      .set(...bearer(owner))
      .send({
        category: 'UTILITIES',
        description: `E2E voiddoc bill ${amount}`,
        amount,
        expenseDate: now(),
        supplierId,
      })
      .expect(201);
    const expenseId = (res.body as { data: { id: string } }).data.id;
    const payable = await prisma.payable.findUniqueOrThrow({
      where: { expenseId },
    });
    return { expenseId, payableId: payable.id };
  };

  const recordPayment = async (direction: PaymentDirection, amount: number) => {
    const res = await request(server())
      .post(api('/finance/payments'))
      .set(...bearer(owner))
      .send({
        direction,
        amount,
        method: PaymentMethod.CASH,
        transactionDate: now(),
      })
      .expect(201);
    return (res.body as { data: { id: string } }).data.id;
  };

  const allocate = (
    paymentId: string,
    line: { receivableId?: string; payableId?: string; amount: number },
  ) =>
    request(server())
      .post(api(`/finance/payments/${paymentId}/allocations`))
      .set(...bearer(owner))
      .send({ allocations: [line] });

  const get = async <T>(path: string, query: object = {}): Promise<T> => {
    const res = await request(server())
      .get(api(path))
      .query(query)
      .set(...bearer(owner))
      .expect(200);
    return (res.body as { data: T }).data;
  };

  type Row = {
    id: string;
    outstanding: string;
    status: string;
    documentReference: string | null;
    partyName: string | null;
  };

  it('names the document and party on receivable and payable rows', async () => {
    const { sale, receivableId } = await createCreditSale(700);
    const { payableId } = await createCreditExpense(300);

    const receivables = await get<Row[]>('/finance/receivables', {
      limit: 100,
    });
    expect(receivables.find((r) => r.id === receivableId)).toMatchObject({
      documentReference: sale.saleNumber,
      partyName: 'E2E Voiddoc Buyer',
    });
    expect(
      await get<Row>(`/finance/receivables/${receivableId}`),
    ).toMatchObject({ documentReference: sale.saleNumber });

    const payables = await get<Row[]>('/purchasing/payables', { limit: 100 });
    expect(payables.find((p) => p.id === payableId)).toMatchObject({
      documentReference: 'E2E voiddoc bill 300',
      partyName: 'E2E Voiddoc Supplier',
    });
    expect(await get<Row>(`/purchasing/payables/${payableId}`)).toMatchObject({
      partyName: 'E2E Voiddoc Supplier',
    });
  });

  it('a cancelled sale leaves receivables, aging and the position, and takes no money', async () => {
    type Aging = { totalOutstanding: string; totalCount: number };
    const before = await get<Aging>('/finance/receivables/aging');
    const { sale, receivableId } = await createCreditSale(1000);
    await request(server())
      .post(api(`/sales/${sale.id}/cancel`))
      .set(...bearer(owner))
      .expect(201);

    const after = await get<Aging>('/finance/receivables/aging');
    expect(after).toMatchObject({
      totalOutstanding: before.totalOutstanding,
      totalCount: before.totalCount,
    });

    const summary = await get<{
      position: { totalReceivable: string; receivableCount: number };
    }>('/finance/summary', { from: new Date(0).toISOString(), to: now() });
    expect(summary.position.receivableCount).toBe(before.totalCount);

    const list = await get<Row[]>('/finance/receivables', { limit: 100 });
    expect(list.map((r) => r.id)).not.toContain(receivableId);

    const detail = await get<Row>(`/finance/receivables/${receivableId}`);
    expect(Number(detail.outstanding)).toBe(0);
    expect(detail.status).toBe('PAID');

    await request(server())
      .post(api(`/sales/${sale.id}/payments`))
      .set(...bearer(owner))
      .send({ amount: 100, method: 'CASH', transactionDate: now() })
      .expect(400);

    const paymentId = await recordPayment(PaymentDirection.INCOMING, 100);
    await allocate(paymentId, { receivableId, amount: 100 }).expect(400);
  });

  it('a voided bill takes no money', async () => {
    const { expenseId, payableId } = await createCreditExpense(450);
    await request(server())
      .post(api(`/purchasing/expenses/${expenseId}/void`))
      .set(...bearer(owner))
      .expect(201);

    expect(
      Number((await get<Row>(`/purchasing/payables/${payableId}`)).outstanding),
    ).toBe(0);
    await request(server())
      .post(api(`/purchasing/payables/${payableId}/payments`))
      .set(...bearer(owner))
      .send({ amount: 100, method: 'CASH', transactionDate: now() })
      .expect(400);
    const paymentId = await recordPayment(PaymentDirection.OUTGOING, 100);
    await allocate(paymentId, { payableId, amount: 100 }).expect(400);
  });

  it('a payment only settles the side matching its direction', async () => {
    const { receivableId } = await createCreditSale(600);
    const { payableId } = await createCreditExpense(600);
    const outgoing = await recordPayment(PaymentDirection.OUTGOING, 100);
    const incoming = await recordPayment(PaymentDirection.INCOMING, 100);

    await allocate(outgoing, { receivableId, amount: 100 }).expect(400);
    await allocate(incoming, { payableId, amount: 100 }).expect(400);
    await allocate(incoming, { receivableId, amount: 100 }).expect(201);
    await allocate(outgoing, { payableId, amount: 100 }).expect(201);
  });

  it('sales summary ignores cancelled and refunded sales', async () => {
    type Summary = {
      kpis: {
        totalSales: { current: number };
        totalInvoices: { current: number };
        outstanding: { current: number };
      };
      trend: { amount: string }[];
      byProduct: { amount: string }[];
      topBuyers: { amount: string }[];
    };
    const query = {
      from: new Date(Date.now() - 86_400_000).toISOString(),
      to: new Date(Date.now() + 86_400_000).toISOString(),
      granularity: 'day',
    };
    const total = (rows: { amount: string }[]) =>
      rows.reduce((s, r) => s + Number(r.amount), 0);
    const before = await get<Summary>('/sales/summary', query);

    const cancelled = await createCreditSale(5000);
    await request(server())
      .post(api(`/sales/${cancelled.sale.id}/cancel`))
      .set(...bearer(owner))
      .expect(201);
    const refunded = await createCreditSale(3000);
    await request(server())
      .post(api(`/sales/${refunded.sale.id}/payments`))
      .set(...bearer(owner))
      .send({ amount: 1000, method: 'CASH', transactionDate: now() })
      .expect(201);
    await request(server())
      .post(api(`/sales/${refunded.sale.id}/refund`))
      .set(...bearer(owner))
      .expect(201);

    const after = await get<Summary>('/sales/summary', query);
    expect(after.kpis.totalSales.current).toBe(before.kpis.totalSales.current);
    expect(after.kpis.totalInvoices.current).toBe(
      before.kpis.totalInvoices.current,
    );
    expect(after.kpis.outstanding.current).toBe(
      before.kpis.outstanding.current,
    );
    expect(total(after.trend)).toBe(total(before.trend));
    expect(total(after.byProduct)).toBe(total(before.byProduct));
    expect(total(after.topBuyers)).toBe(total(before.topBuyers));

    // A part-paid sale that was refunded owes nothing either.
    const aging = await get<{ totalOutstanding: string }>(
      '/finance/receivables/aging',
    );
    const open = await get<Row[]>('/finance/receivables', { limit: 100 });
    expect(Number(aging.totalOutstanding)).toBe(
      open.reduce((s, r) => s + Number(r.outstanding), 0),
    );
  });

  it('lists only open receivables, earliest due first, and keeps payment notes', async () => {
    const paid = await createCreditSale(200);
    const late = await createCreditSale(210);
    const soon = await createCreditSale(220);
    const due = (id: string, days: number) =>
      prisma.receivable.update({
        where: { id },
        data: { dueDate: new Date(Date.now() + days * 86_400_000) },
      });
    await due(late.receivableId, 30);
    await due(soon.receivableId, 3);
    const res = await request(server())
      .post(api(`/sales/${paid.sale.id}/payments`))
      .set(...bearer(owner))
      .send({
        amount: 200,
        method: 'CASH',
        transactionDate: now(),
        notes: 'at the gate',
      })
      .expect(201);
    const paymentId = (res.body as { data: { payment: { id: string } } }).data
      .payment.id;
    expect(
      (
        await prisma.financePayment.findUniqueOrThrow({
          where: { id: paymentId },
        })
      ).notes,
    ).toBe('at the gate');

    const rows = await get<Row[]>('/finance/receivables', {
      open: 'true',
      sortBy: 'dueDate',
      sortOrder: 'asc',
      limit: 100,
    });
    const ids = rows.map((r) => r.id);
    expect(ids).not.toContain(paid.receivableId);
    expect(ids.indexOf(soon.receivableId)).toBeLessThan(
      ids.indexOf(late.receivableId),
    );
  });

  it.each(['asc', 'desc'])(
    'pages open receivables by due date (%s) one at a time without skipping or repeating',
    async (sortOrder) => {
      const day = new Date(Date.now() + 10 * 86_400_000);
      // Two rows sharing a date, one other date and two with none.
      for (const dueDate of [day, day, new Date(), null, null]) {
        const { receivableId } = await createCreditSale(100);
        await prisma.receivable.update({
          where: { id: receivableId },
          data: { dueDate },
        });
      }
      const query = { open: 'true', sortBy: 'dueDate', sortOrder };
      const all = (
        await get<Row[]>('/finance/receivables', { ...query, limit: 100 })
      ).map((r) => r.id);
      expect(all.length).toBeGreaterThanOrEqual(5);

      const paged: string[] = [];
      let cursor: string | undefined;
      do {
        const res = await request(server())
          .get(api('/finance/receivables'))
          .query({ ...query, limit: 1, ...(cursor ? { cursor } : {}) })
          .set(...bearer(owner))
          .expect(200);
        const body = res.body as {
          data: Row[];
          meta: { hasNextPage: boolean; endCursor: string | null };
        };
        paged.push(...body.data.map((r) => r.id));
        cursor = body.meta.hasNextPage ? body.meta.endCursor! : undefined;
      } while (cursor && paged.length <= all.length);
      expect(paged).toEqual(all);
    },
  );

  it('rejects a fixed asset bought in the future or worth more scrapped than new', async () => {
    const create = (body: object) =>
      request(server())
        .post(api('/finance/assets'))
        .set(...bearer(owner))
        .send({ name: 'E2E pump', purchasePrice: 1000, ...body });
    await create({ purchaseDate: '2999-01-01' }).expect(400);
    await create({ purchaseDate: '2020-01-01', salvageValue: 1001 }).expect(
      400,
    );
    await create({ purchaseDate: '2020-01-01', salvageValue: 1000 }).expect(
      201,
    );
    await prisma.fixedAsset.deleteMany({ where: { farmId } });
  });
});
