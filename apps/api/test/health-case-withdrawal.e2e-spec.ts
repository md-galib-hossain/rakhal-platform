import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

/**
 * A treatment logged on a case must hold the animal's milk and meat for as long as the medicine
 * says, without the caller typing the days: neither client sends them. Typed days still win.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Health — case treatment withholds by the medicine (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let userId: string;
  let medicineId: string;
  const cattleIds: string[] = [];
  const stamp = Date.now();

  const DAY = 86_400_000;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    userId = (
      await prisma.user.findFirstOrThrow({
        where: { email: 'owner@demo.rakhal.test' },
        select: { id: true },
      })
    ).id;
    const unit = await prisma.unit.findFirstOrThrow({
      where: { farmId: null, symbol: 'mL' },
    });
    medicineId = (
      await prisma.medicine.create({
        data: {
          farmId: owner.farmId,
          name: `E2E-WITHHOLD-Med-${stamp}`,
          type: 'INJECTABLE',
          category: 'ANTIBIOTIC',
          unitId: unit.id,
          currentStock: 1000,
          costPerUnit: 0,
          purchaseDate: new Date().toISOString(),
          expiryDate: new Date(Date.now() + 365 * DAY).toISOString(),
          milkWithdrawalDays: 3,
          meatWithdrawalDays: 10,
          createdBy: userId,
        },
      })
    ).id;
  }, 30_000);

  afterAll(async () => {
    const where = { cattleId: { in: cattleIds } };
    await prisma.safetyWithdrawal.deleteMany({ where });
    await prisma.treatmentLog.deleteMany({ where });
    await prisma.healthCase.deleteMany({ where });
    for (const id of cattleIds) {
      await prisma.cattle.delete({ where: { id } }).catch(() => undefined);
    }
    await prisma.medicine
      .delete({ where: { id: medicineId } })
      .catch(() => undefined);
    await ctx.app.close();
  });

  const treat = async (label: string, body: Record<string, unknown>) => {
    const cow = await prisma.cattle.create({
      data: {
        farmId: owner.farmId,
        tagNumber: `E2E-WITHHOLD-${label}-${stamp}`,
        gender: 'FEMALE',
        productionStatus: 'MILKING',
        createdBy: userId,
      },
    });
    cattleIds.push(cow.id);
    const healthCase = await prisma.healthCase.create({
      data: {
        farmId: owner.farmId,
        cattleId: cow.id,
        caseCode: `HC-E2E-WITHHOLD-${label}-${stamp}`,
        note: 'Mastitis',
        careType: 'CURATIVE',
        priority: 'HIGH',
        reportedBy: userId,
      },
    });
    await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/health/cases/${healthCase.id}/log-treatment`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ doseAmount: 5, doseUnit: 'mL', route: 'IM', ...body })
      .expect(201);
    return prisma.safetyWithdrawal.findMany({ where: { cattleId: cow.id } });
  };

  const daysAhead = (date: Date | null) =>
    date && Math.round((date.getTime() - Date.now()) / DAY);

  it('holds for the medicine days when none are typed', async () => {
    const [hold, ...more] = await treat('A', { medicineId });
    expect(more).toHaveLength(0);
    expect(daysAhead(hold.milkWithdrawalUntil)).toBe(3);
    expect(daysAhead(hold.meatWithdrawalUntil)).toBe(10);
  });

  it('keeps typed days over the medicine days', async () => {
    const [hold] = await treat('B', { medicineId, milkWithdrawalDays: 5 });
    expect(daysAhead(hold.milkWithdrawalUntil)).toBe(5);
    expect(daysAhead(hold.meatWithdrawalUntil)).toBe(10);
  });

  it('makes no hold when both are typed as zero', async () => {
    const holds = await treat('C', {
      medicineId,
      milkWithdrawalDays: 0,
      meatWithdrawalDays: 0,
    });
    expect(holds).toHaveLength(0);
  });

  it('makes no hold for a hand-typed medicine outside inventory', async () => {
    const holds = await treat('D', {
      outsideInventory: true,
      medicineName: 'E2E herbal paste',
    });
    expect(holds).toHaveLength(0);
  });
});
