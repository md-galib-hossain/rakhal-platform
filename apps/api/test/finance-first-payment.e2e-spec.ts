import request from 'supertest';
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
 * A new farm has no wallet: the first payment creates it inside the payment's own transaction, so every check on
 * it has to read through that transaction (T-20261224-galib-01).
 */
describe('First payment on a farm with no wallet (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  const farms: { userId: string; farmId: string }[] = [];

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const now = () => new Date().toISOString();

  const newFarm = async (): Promise<{ owner: AuthedUser; farmId: string }> => {
    const farm = await createThrowawayOwner(
      ctx,
      prisma,
      `E2E-FIRSTPAY-${Date.now()}-${farms.length}`,
    );
    farms.push(farm);
    expect(
      await prisma.financialAccount.count({ where: { farmId: farm.farmId } }),
    ).toBe(0);
    return farm;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
  }, 60_000);

  afterAll(async () => {
    for (const farm of farms) {
      const where = { where: { farmId: farm.farmId } };
      await prisma.paymentAllocation.deleteMany({
        where: { payment: { farmId: farm.farmId } },
      });
      await prisma.financePayment.deleteMany(where).catch(() => undefined);
      await prisma.receivable.deleteMany(where).catch(() => undefined);
      await prisma.saleLine
        .deleteMany({ where: { sale: { farmId: farm.farmId } } })
        .catch(() => undefined);
      await prisma.sale.deleteMany(where).catch(() => undefined);
      await prisma.otherIncome.deleteMany(where).catch(() => undefined);
      await prisma.payable.deleteMany(where).catch(() => undefined);
      await prisma.purchaseLine
        .deleteMany({ where: { purchase: { farmId: farm.farmId } } })
        .catch(() => undefined);
      await prisma.purchase.deleteMany(where).catch(() => undefined);
      await prisma.equipment.deleteMany(where).catch(() => undefined);
      await prisma.financialAccount.deleteMany(where).catch(() => undefined);
      await deleteThrowawayOwner(prisma, farm);
    }
    await ctx.app.close();
  });

  it('POST /finance/payments creates the wallet and records the payment', async () => {
    const { owner, farmId } = await newFarm();
    await request(server())
      .post(api('/finance/payments'))
      .set(...bearer(owner))
      .send({
        direction: 'INCOMING',
        amount: 100,
        method: 'CASH',
        transactionDate: now(),
      })
      .expect(201);
    expect(await prisma.financialAccount.count({ where: { farmId } })).toBe(1);
  });

  it('POST /sales/:id/payments works as the first payment', async () => {
    const { owner, farmId } = await newFarm();
    const sale = await request(server())
      .post(api('/sales/manure'))
      .set(...bearer(owner))
      .send({ totalAmount: 500, amountReceived: 0, saleDate: now() })
      .expect(201);
    const saleId = (sale.body as { data: { sale: { id: string } } }).data.sale
      .id;
    await request(server())
      .post(api(`/sales/${saleId}/payments`))
      .set(...bearer(owner))
      .send({ amount: 500, method: 'CASH', transactionDate: now() })
      .expect(201);
    expect(await prisma.financialAccount.count({ where: { farmId } })).toBe(1);
  });

  it('POST /finance/income works as the first money entry', async () => {
    const { owner } = await newFarm();
    const categories = await request(server())
      .get(api('/finance/income/categories'))
      .set(...bearer(owner))
      .expect(200);
    const categoryId = (categories.body as { data: { id: string }[] }).data[0]
      .id;
    await request(server())
      .post(api('/finance/income'))
      .set(...bearer(owner))
      .send({ categoryId, amount: 100, date: now() })
      .expect(201);
  });

  it('a purchase paid at once works as the first money entry', async () => {
    const { owner } = await newFarm();
    await request(server())
      .post(api('/purchasing/purchases'))
      .set(...bearer(owner))
      .send({
        purchaseDate: now(),
        paidAmount: 50,
        lines: [
          {
            newItem: { kind: 'EQUIPMENT', name: 'E2E first-pay bucket' },
            quantity: 1,
            unitCost: 50,
          },
        ],
      })
      .expect(201);
  });
});
