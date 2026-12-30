import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

/**
 * Health record safety: a retried or raced dose must not draw stock or post cost twice, a finished
 * or skipped step cannot be reopened, and a preventive dose is not sickness.
 *
 * Runs on its own throwaway farm. Requires the dev stack up + `pnpm seed` (units).
 */
describe('Health record safety', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let t: ThrowawayOwner;
  let seq = 0;

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const unique = () => `${Date.now()}-${(seq += 1)}`;
  const post = (path: string, body: object = {}) =>
    request(ctx.app.getHttpServer())
      .post(api(path))
      .set('Authorization', `Bearer ${t.owner.token}`)
      .send(body);
  const get = (path: string) =>
    request(ctx.app.getHttpServer())
      .get(api(path))
      .set('Authorization', `Bearer ${t.owner.token}`);

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    t = await createThrowawayOwner(
      ctx,
      prisma,
      `E2E Record Safety ${unique()}`,
    );
  }, 30_000);

  afterAll(async () => {
    if (t) await deleteThrowawayOwner(prisma, t);
    await ctx.app.close();
  });

  async function createCow() {
    const cow = await prisma.cattle.create({
      data: {
        farmId: t.farmId,
        tagNumber: `E2E-SAFE-${unique()}`,
        gender: 'FEMALE',
        productionStatus: 'MILKING',
        createdBy: t.userId,
      },
    });
    return cow.id;
  }

  async function createMedicine(currentStock = 50) {
    const now = new Date();
    const med = await prisma.medicine.create({
      data: {
        farmId: t.farmId,
        name: `E2E Safety Medicine ${unique()}`,
        type: 'LIQUID',
        category: 'ANTIPARASITIC',
        unitId: 'unit_bottle',
        currentStock,
        costPerUnit: 20,
        milkWithdrawalDays: 3,
        purchaseDate: now,
        expiryDate: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000),
        createdBy: t.userId,
      },
    });
    return med.id;
  }

  async function createCase(cattleId: string, careType = 'CURATIVE') {
    return prisma.healthCase.create({
      data: {
        farmId: t.farmId,
        cattleId,
        caseCode: `HC-SAFE-${unique()}`,
        note: 'Record safety',
        careType: careType as 'CURATIVE' | 'PREVENTIVE',
        priority: 'LOW',
        reportedBy: t.userId,
      },
    });
  }

  /** A medicine step on an open case, plus the stock it will draw from. */
  async function createCaseStep(currentStock = 50) {
    const cattleId = await createCow();
    const medicineId = await createMedicine(currentStock);
    const healthCase = await createCase(cattleId);
    const task = await prisma.healthTask.create({
      data: {
        farmId: t.farmId,
        cattleId,
        healthCaseId: healthCase.id,
        taskCode: `SAFE-${unique()}`,
        taskDate: new Date('2031-01-01'),
        dueDateTime: new Date('2031-01-01'),
        taskType: 'MEDICINE',
        title: 'Dose',
        medicineId,
        doseAmount: 5,
      },
    });
    return {
      cattleId,
      medicineId,
      caseId: healthCase.id,
      taskId: task.id,
      url: `/health/cases/${healthCase.id}/log-treatment`,
      body: { healthTaskId: task.id },
    };
  }

  async function applyPlan(category: 'TREATMENT' | 'DEWORMING') {
    const cattleId = await createCow();
    const medicineId = await createMedicine();
    const plan = await post('/health/plans', {
      name: `E2E Safety Plan ${unique()}`,
      category,
      planType: category === 'TREATMENT' ? 'MEDICAL' : 'PREVENTION',
      steps: [
        {
          dayNumber: 1,
          title: 'Dose',
          actionType: 'DEWORMING',
          medicineId,
          doseAmount: 5,
          doseUnit: 'ml',
          route: 'ORAL',
        },
      ],
    });
    expect(plan.status).toBe(201);
    const planId = plan.body.data.id as string;
    const applied = await post(`/health/plans/${planId}/apply`, {
      cattleIds: [cattleId],
    });
    expect(applied.status).toBe(201);
    const task = await prisma.healthTask.findFirstOrThrow({
      where: { farmId: t.farmId, healthPlanId: planId, cattleId },
    });
    return { cattleId, medicineId, task };
  }

  /** What one recorded dose of 5 must leave behind, however often it was sent. */
  async function expectOneDose(taskId: string, medicineId: string) {
    const logs = await prisma.treatmentLog.findMany({
      where: { farmId: t.farmId, healthTaskId: taskId },
    });
    expect(logs).toHaveLength(1);
    const medicine = await prisma.medicine.findUniqueOrThrow({
      where: { id: medicineId },
    });
    expect(medicine.currentStock).toBe(45);
    expect(
      await prisma.medicineStockMovement.count({
        where: { farmId: t.farmId, medicineId, reason: 'TREATMENT' },
      }),
    ).toBe(1);
    expect(
      await prisma.expense.count({
        where: { farmId: t.farmId, cattleId: logs[0].cattleId },
      }),
    ).toBe(1);
    expect(
      await prisma.safetyWithdrawal.count({
        where: { farmId: t.farmId, treatmentLogId: logs[0].id },
      }),
    ).toBe(1);
    return logs[0];
  }

  it('a repeated case dose returns the first record and draws nothing more', async () => {
    const s = await createCaseStep();
    const first = await post(s.url, s.body);
    expect(first.status).toBe(201);
    const second = await post(s.url, s.body);
    expect(second.status).toBeLessThan(300);
    expect(second.body.data.alreadyCompleted).toBe(true);
    const log = await expectOneDose(s.taskId, s.medicineId);
    expect(second.body.data.treatmentLog.id).toBe(log.id);
  });

  it('two doses sent at once for one step record only one', async () => {
    const s = await createCaseStep();
    const results = await Promise.all([
      post(s.url, s.body),
      post(s.url, s.body),
    ]);
    for (const res of results) expect(res.status).toBeLessThan(300);
    expect(
      results.filter((r) => r.body.data.alreadyCompleted === true),
    ).toHaveLength(1);
    await expectOneDose(s.taskId, s.medicineId);
  });

  it('a retry of the step that closed the case still answers with the record', async () => {
    const { task, medicineId } = await applyPlan('TREATMENT');
    const url = `/health/cases/${task.healthCaseId}/log-treatment`;
    const first = await post(url, { healthTaskId: task.id });
    expect(first.status).toBe(201);
    expect(first.body.data.autoClosed).toBeTruthy();
    const second = await post(url, { healthTaskId: task.id });
    expect(second.status).toBeLessThan(300);
    expect(second.body.data.alreadyCompleted).toBe(true);
    await expectOneDose(task.id, medicineId);
  });

  it('a repeated round dose returns the first record and draws nothing more', async () => {
    const { task, medicineId } = await applyPlan('DEWORMING');
    const url = `/health/tasks/${task.id}/log-treatment`;
    const first = await post(url);
    expect(first.status).toBe(201);
    const second = await post(url);
    expect(second.status).toBeLessThan(300);
    expect(second.body.data.alreadyCompleted).toBe(true);
    const log = await expectOneDose(task.id, medicineId);
    expect(second.body.data.treatmentLog.id).toBe(log.id);
  });

  it('a skipped step takes no dose and cannot be skipped or moved again', async () => {
    const s = await createCaseStep();
    expect((await post(`/health/tasks/${s.taskId}/skip`, {})).status).toBe(201);
    expect((await post(s.url, s.body)).status).toBe(409);
    expect((await post(`/health/tasks/${s.taskId}/skip`, {})).status).toBe(409);
    const moved = await post(`/health/tasks/${s.taskId}/reschedule`, {
      newDueDateTime: '2031-02-01T00:00:00.000Z',
    });
    expect(moved.status).toBe(409);

    const round = await applyPlan('DEWORMING');
    await post(`/health/tasks/${round.task.id}/skip`, {});
    expect(
      (await post(`/health/tasks/${round.task.id}/log-treatment`)).status,
    ).toBe(409);

    const medicine = await prisma.medicine.findUniqueOrThrow({
      where: { id: s.medicineId },
    });
    expect(medicine.currentStock).toBe(50);
  });

  it('a dosed step cannot be skipped or rescheduled; an open one can', async () => {
    const s = await createCaseStep();
    await post(s.url, s.body);
    const move = { newDueDateTime: '2031-02-01T00:00:00.000Z' };
    expect((await post(`/health/tasks/${s.taskId}/skip`, {})).status).toBe(409);
    expect(
      (await post(`/health/tasks/${s.taskId}/reschedule`, move)).status,
    ).toBe(409);
    const task = await prisma.healthTask.findUniqueOrThrow({
      where: { id: s.taskId },
    });
    expect(task.status).toBe('COMPLETED');

    const open = await createCaseStep();
    const url = `/health/tasks/${open.taskId}`;
    expect((await post(`${url}/reschedule`, move)).status).toBe(201);
    expect((await post(`${url}/reschedule`, move)).status).toBe(201);
    expect((await post(`${url}/skip`, {})).status).toBe(201);
  });

  it('a dose refused for stock leaves the step open', async () => {
    const s = await createCaseStep(2);
    expect((await post(s.url, s.body)).status).toBe(400);
    const task = await prisma.healthTask.findUniqueOrThrow({
      where: { id: s.taskId },
    });
    expect(task.status).toBe('PENDING');
    expect(
      await prisma.treatmentLog.count({
        where: { farmId: t.farmId, healthTaskId: s.taskId },
      }),
    ).toBe(0);
  });

  it('a step completed without a dose does not take one later', async () => {
    const s = await createCaseStep();
    await prisma.healthTask.update({
      where: { id: s.taskId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    expect((await post(s.url, s.body)).status).toBe(409);
  });

  it('a preventive round dose is backed by a closed case', async () => {
    const { task, cattleId } = await applyPlan('DEWORMING');
    const res = await post(`/health/tasks/${task.id}/log-treatment`);
    expect(res.status).toBe(201);
    const backing = await prisma.healthCase.findUniqueOrThrow({
      where: { id: res.body.data.treatmentLog.healthCaseId },
    });
    expect(backing.careType).toBe('PREVENTIVE');
    expect(backing.status).toBe('CLOSED');
    expect(backing.closedDate).not.toBeNull();

    const sick = await get(`/health/sick-bay?cattleId=${cattleId}`);
    expect(sick.body.data).toHaveLength(0);
  });

  it('sick bay and dashboard count sickness only, and each sick animal once', async () => {
    const before = (await get('/health/dashboard')).body.data;

    const vaccinated = await createCow();
    // A row left ACTIVE by the old behaviour.
    await createCase(vaccinated, 'PREVENTIVE');
    const sickCow = await createCow();
    await createCase(sickCow);
    await createCase(sickCow);

    const after = (await get('/health/dashboard')).body.data;
    expect(after.sickBayCount - before.sickBayCount).toBe(2);
    expect(after.totalAnimalCount - before.totalAnimalCount).toBe(2);
    expect(after.healthyAnimalCount - before.healthyAnimalCount).toBe(1);

    const list = await get(`/health/sick-bay?cattleId=${vaccinated}`);
    expect(list.body.data).toHaveLength(0);
  });
});
