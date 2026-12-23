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
 * Purchase payment status counts what was paid up front (T-20261221-galib-04, owner option A):
 * paid = up front + allocated payments, outstanding = total - paid. A purchase part-paid when it was recorded
 * reads PARTIALLY_PAID (row, `?paymentStatus=` filter and payable), a credit purchase UNPAID, a settled one PAID,
 * a voided one has no status. Requires the dev stack up + `pnpm seed`.
 */
describe('Purchasing — payment status counts the up-front payment (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const run = `E2E-PS-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const created: string[] = [];
  let supplierId: string;
  let feedItemId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    const supplier = await prisma.supplier.create({
      data: { farmId: owner.farmId, name: `${run} Supplier` },
    });
    supplierId = supplier.id;
    const feed = await prisma.feedItem.findFirst({
      where: { farmId: owner.farmId, deletedAt: null },
      select: { id: true },
    });
    if (!feed) throw new Error('demo seed has no feed item');
    feedItemId = feed.id;
  }, 30_000);

  afterAll(async () => {
    // Void what can be voided (a purchase with an allocated payment cannot be).
    for (const id of created) {
      await request(server())
        .post(api(`/purchasing/purchases/${id}/void`))
        .set(...bearer(owner))
        .catch(() => undefined);
    }
    await prisma.idempotencyKey
      .deleteMany({ where: { key: { startsWith: run } } })
      .catch(() => undefined);
    await ctx.app.close();
  });

  const today = (): string => new Date().toISOString().slice(0, 10);

  async function createPurchase(
    label: string,
    total: number,
    paidAmount?: number,
  ): Promise<string> {
    const res = await request(server())
      .post(api('/purchasing/purchases'))
      .set(...bearer(owner))
      .set('Idempotency-Key', `${run}-${label}`)
      .send({
        supplierId,
        purchaseDate: today(),
        dueDate: '2099-01-01',
        ...(paidAmount !== undefined ? { paidAmount } : {}),
        lines: [{ feedItemId, quantity: 1, unitCost: total }],
      });
    expect(res.status).toBe(201);
    created.push(res.body.data.id);
    return res.body.data.id as string;
  }

  type Row = {
    paymentStatus: string | null;
    outstanding: string;
    paidAmount: string;
    status: string;
  };

  async function rows(query = ''): Promise<Record<string, Row>> {
    const res = await request(server())
      .get(
        api(
          `/purchasing/purchases?search=${encodeURIComponent(run)}&limit=100${query}`,
        ),
      )
      .set(...bearer(owner));
    expect(res.status).toBe(200);
    return Object.fromEntries(
      res.body.data.map((r: Row & { id: string }) => [r.id, r]),
    );
  }

  async function payableOf(purchaseId: string): Promise<string> {
    const p = await prisma.payable.findUnique({ where: { purchaseId } });
    if (!p) throw new Error('no payable');
    return p.id;
  }

  async function pay(purchaseId: string, amount: number, label: string) {
    const res = await request(server())
      .post(api(`/purchasing/payables/${await payableOf(purchaseId)}/payments`))
      .set(...bearer(owner))
      .set('Idempotency-Key', `${run}-${label}`)
      .send({ amount, method: 'CASH', transactionDate: today() });
    expect(res.status).toBe(201);
  }

  it('part paid at creation reads PARTIALLY_PAID, credit reads UNPAID, and the filter splits them the same way', async () => {
    const part = await createPurchase('part', 1000, 400);
    const credit = await createPurchase('credit', 500);

    const all = await rows();
    expect(all[part]).toMatchObject({
      paymentStatus: 'PARTIALLY_PAID',
      paidAmount: '400.00',
      outstanding: '600.00',
    });
    expect(all[credit]).toMatchObject({
      paymentStatus: 'UNPAID',
      paidAmount: '0.00',
      outstanding: '500.00',
    });

    const partial = await rows('&paymentStatus=PARTIALLY_PAID');
    expect(Object.keys(partial)).toContain(part);
    expect(Object.keys(partial)).not.toContain(credit);
    const unpaid = await rows('&paymentStatus=UNPAID');
    expect(Object.keys(unpaid)).toContain(credit);
    expect(Object.keys(unpaid)).not.toContain(part);
  });

  it('the payable of a part-paid purchase is PARTIALLY_PAID too, with the same outstanding', async () => {
    const part = await createPurchase('payable-part', 800, 300);
    const credit = await createPurchase('payable-credit', 200);
    const one = await request(server())
      .get(api(`/purchasing/payables/${await payableOf(part)}`))
      .set(...bearer(owner));
    expect(one.status).toBe(200);
    expect(one.body.data.status).toBe('PARTIALLY_PAID');
    expect(one.body.data.outstanding).toBe('500');
    expect(one.body.data.purchase).toBeUndefined();
    const other = await request(server())
      .get(api(`/purchasing/payables/${await payableOf(credit)}`))
      .set(...bearer(owner));
    expect(other.body.data.status).toBe('UNPAID');

    const list = await request(server())
      .get(api('/purchasing/payables?limit=100'))
      .set(...bearer(owner));
    const byPurchase = new Map<string, { status: string }>(
      list.body.data.map((p: { purchaseId: string; status: string }) => [
        p.purchaseId,
        p,
      ]),
    );
    expect(byPurchase.get(part)?.status).toBe('PARTIALLY_PAID');
    expect(byPurchase.get(credit)?.status).toBe('UNPAID');
    expect(list.body.data[0].purchase).toBeUndefined();
  });

  it('a later payment on top keeps PARTIALLY_PAID; paying the rest makes it PAID', async () => {
    const part = await createPurchase('later', 1000, 400);
    await pay(part, 100, 'later-1');
    expect((await rows())[part]).toMatchObject({
      paymentStatus: 'PARTIALLY_PAID',
      paidAmount: '500.00',
      outstanding: '500.00',
    });
    await pay(part, 500, 'later-2');
    expect((await rows())[part]).toMatchObject({
      paymentStatus: 'PAID',
      paidAmount: '1000.00',
      outstanding: '0.00',
    });
    expect(Object.keys(await rows('&paymentStatus=PAID'))).toContain(part);
    expect(
      Object.keys(await rows('&paymentStatus=PARTIALLY_PAID')),
    ).not.toContain(part);
  });

  it('a credit purchase becomes PARTIALLY_PAID after its first payment', async () => {
    const credit = await createPurchase('credit-pay', 600);
    await pay(credit, 100, 'credit-pay-1');
    expect((await rows())[credit]).toMatchObject({
      paymentStatus: 'PARTIALLY_PAID',
      paidAmount: '100.00',
      outstanding: '500.00',
    });
  });

  it('a purchase paid in full at creation is PAID', async () => {
    const full = await createPurchase('full', 300, 300);
    expect((await rows())[full]).toMatchObject({
      paymentStatus: 'PAID',
      outstanding: '0.00',
      paidAmount: '300.00',
    });
  });

  it('a voided part-paid purchase has no payment status and matches no payment filter', async () => {
    const part = await createPurchase('void', 700, 200);
    const voided = await request(server())
      .post(api(`/purchasing/purchases/${part}/void`))
      .set(...bearer(owner));
    expect(voided.status).toBe(201);
    expect((await rows())[part]).toMatchObject({
      status: 'VOIDED',
      paymentStatus: null,
      outstanding: '0.00',
      paidAmount: '0.00',
    });
    for (const status of ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE']) {
      expect(Object.keys(await rows(`&paymentStatus=${status}`))).not.toContain(
        part,
      );
    }
  });

  it('the purchasing summary agrees with the rows: paid counts the up-front part', async () => {
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const res = await request(server())
      .get(api(`/purchasing/summary?from=${from}&to=${to}`))
      .set(...bearer(owner));
    expect(res.status).toBe(200);
    const { totalPurchases, paidAmount, payable } = res.body.data.kpis;
    expect(totalPurchases.current).toBeGreaterThan(0);
    expect(
      Math.round((totalPurchases.current - paidAmount.current) * 100),
    ).toBe(Math.round(payable.current * 100));
  });
});
