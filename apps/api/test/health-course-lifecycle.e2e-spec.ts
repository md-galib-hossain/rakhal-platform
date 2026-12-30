import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

/**
 * A course followed through its final dose. Finishing a case archives it (`deletedAt`), which must not take the animal
 * out of its course: the course stays listed as finished, keeps its counts, and can still be cancelled as a mistake.
 */
describe('Health — a course through its final dose', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let farm: ThrowawayOwner;
  let owner: AuthedUser;
  let medicineId: string;
  let mlUnitId: string;
  let seq = 0;

  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const auth = (): [string, string] => [
    'Authorization',
    `Bearer ${owner.token}`,
  ];
  const get = (p: string) =>
    request(server())
      .get(api(p))
      .set(...auth());
  const post = (p: string, body: object = {}) =>
    request(server())
      .post(api(p))
      .set(...auth())
      .send(body);

  const makeCow = async () =>
    (
      await prisma.cattle.create({
        data: {
          farmId: farm.farmId,
          tagNumber: `E2E-COURSE-${++seq}`,
          gender: 'FEMALE',
          createdBy: farm.userId,
        },
      })
    ).id;

  const makeCourse = async (cows: number) => {
    const name = `E2E-COURSE-Plan-${++seq}`;
    const plan = await post('/health/plans', {
      name,
      category: 'TREATMENT',
      planType: 'MEDICAL',
      steps: [
        {
          dayNumber: 1,
          title: 'Only dose',
          actionType: 'MEDICINE',
          medicineId,
          doseAmount: 100,
          doseUnitId: mlUnitId,
        },
      ],
    }).expect(201);
    const planId = plan.body.data.id as string;
    const cattleIds: string[] = [];
    for (let i = 0; i < cows; i++) cattleIds.push(await makeCow());
    const applied = await post(`/health/plans/${planId}/apply`, {
      cattleIds,
    }).expect(201);
    const caseIds = (
      applied.body.data.results as { healthCaseId: string }[]
    ).map((r) => r.healthCaseId);
    const listed = await get(`/health/rounds?search=${name}`).expect(200);
    const key = listed.body.data[0].roundKey as string;
    const path = `/health/rounds/${encodeURIComponent(key)}`;
    return { name, planId, cattleIds, caseIds, key, path };
  };

  const stock = async () =>
    Number(
      (
        await prisma.medicineBatch.aggregate({
          where: { medicineId },
          _sum: { currentStock: true },
        })
      )._sum.currentStock,
    );

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    farm = await createThrowawayOwner(ctx, prisma, 'E2E COURSE farm');
    owner = farm.owner;
    mlUnitId = (
      await prisma.unit.findFirstOrThrow({
        where: { farmId: null, symbol: 'mL' },
      })
    ).id;
    const expiryDate = new Date(Date.now() + 365 * 86_400_000);
    medicineId = (
      await prisma.medicine.create({
        data: {
          farmId: farm.farmId,
          name: 'E2E-COURSE-Med',
          type: 'INJECTABLE',
          category: 'ANTIBIOTIC',
          unitId: mlUnitId,
          currentStock: 10000,
          costPerUnit: 2,
          purchaseDate: new Date().toISOString(),
          expiryDate: expiryDate.toISOString(),
          milkWithdrawalDays: 2,
          meatWithdrawalDays: 3,
          createdBy: farm.userId,
        },
      })
    ).id;
    await prisma.medicineBatch.create({
      data: {
        medicineId,
        farmId: farm.farmId,
        batchCode: 'E2E-COURSE-B1',
        currentStock: 10000,
        costPerUnit: 2,
        purchaseDate: new Date(),
        expiryDate,
        createdBy: farm.userId,
      },
    });
  }, 60_000);

  afterAll(async () => {
    if (farm) await deleteThrowawayOwner(prisma, farm);
    await ctx.app.close();
  }, 60_000);

  it('a fully recorded course is listed as finished, with a readable grid', async () => {
    const course = await makeCourse(2);
    const first = await post(`${course.path}/record`, {
      columnKey: 's1',
    }).expect(200);
    expect(first.body.data).toMatchObject({ recorded: 2, remaining: 0 });

    const finished = await get(
      `/health/rounds?status=FINISHED&search=${course.name}`,
    ).expect(200);
    expect(finished.body.data).toEqual([
      expect.objectContaining({
        roundKey: course.key,
        animalCount: 2,
        stepsTotal: 2,
        stepsDone: 2,
        status: 'FINISHED',
      }),
    ]);
    const grid = await get(`${course.path}/grid`).expect(200);
    expect(grid.body.data.round.animalCount).toBe(2);
    expect(grid.body.data.rows).toHaveLength(2);

    const again = await post(`${course.path}/record`, {
      columnKey: 's1',
    }).expect(200);
    expect(again.body.data).toMatchObject({
      recorded: 0,
      alreadyDone: 2,
      failed: [],
    });

    const plans = await get(`/health/plans?search=${course.name}`).expect(200);
    expect(plans.body.data[0].stats).toMatchObject({
      appliedTo: 2,
      inProgress: 0,
    });

    // already in the course: not given a second row
    const added = await post(`${course.path}/animals`, {
      cattleIds: [course.cattleIds[0]],
    }).expect(201);
    expect(added.body.data).toMatchObject({ addedCount: 0, skippedCount: 1 });
  });

  it('a part-recorded course keeps every animal, and cancelling it reverses the dose', async () => {
    const course = await makeCourse(3);
    const before = await stock();
    await post(`${course.path}/record`, {
      columnKey: 's1',
      excludeCattleIds: course.cattleIds.slice(1),
    }).expect(200);
    expect(await stock()).toBe(before - 100);
    const log = await prisma.treatmentLog.findFirstOrThrow({
      where: { healthCaseId: course.caseIds[0] },
    });

    const grid = await get(`${course.path}/grid`).expect(200);
    expect(grid.body.data.round).toMatchObject({
      animalCount: 3,
      stepsTotal: 3,
      stepsDone: 1,
      status: 'RUNNING',
    });

    const cancelled = await post(`${course.path}/cancel`).expect(200);
    expect(cancelled.body.data).toMatchObject({
      animals: 3,
      stepsRemoved: 3,
      dosesReversed: 1,
      casesRemoved: 3,
    });
    expect(await stock()).toBe(before);
    expect(
      (
        await prisma.expense.findUniqueOrThrow({
          where: { id: log.financeTransactionId! },
        })
      ).voidedAt,
    ).not.toBeNull();
    expect(
      await prisma.safetyWithdrawal.count({
        where: { treatmentLogId: log.id, status: 'CANCELLED' },
      }),
    ).toBe(1);
    await get(`${course.path}/grid`).expect(404);
    // removed as a mistake: no closing date left to count it as a past sickness
    expect(
      await prisma.healthCase.findUniqueOrThrow({
        where: { id: course.caseIds[0] },
        select: { closedDate: true, closeReason: true, healthPlanId: true },
      }),
    ).toEqual({ closedDate: null, closeReason: null, healthPlanId: null });
  });

  it('an animal closed by hand stays in its course', async () => {
    const course = await makeCourse(2);
    await post(`/health/cases/${course.caseIds[0]}/close`, {
      outcome: 'RECOVERED',
    }).expect(201);

    const grid = await get(`${course.path}/grid`).expect(200);
    expect(grid.body.data.round).toMatchObject({
      animalCount: 2,
      stepsTotal: 2,
      stepsDone: 0,
    });
    const plans = await get(`/health/plans?search=${course.name}`).expect(200);
    expect(plans.body.data[0].stats).toMatchObject({
      appliedTo: 2,
      recovered: 1,
    });
  });

  it('the no-course step list and the summary count the same work', async () => {
    const before = (await get('/health/summary').expect(200)).body.data.work;
    const count = (w: Record<string, number>) => w.late + w.today + w.later;
    const [live, closed, sold] = [
      await makeCow(),
      await makeCow(),
      await makeCow(),
    ];
    const addStep = async (cattleId: string) => {
      const opened = await post('/health/cases', {
        cattleId,
        note: 'E2E by hand',
        careType: 'CURATIVE',
        priority: 'LOW',
      }).expect(201);
      const healthCaseId = opened.body.data.id as string;
      const task = await prisma.healthTask.create({
        data: {
          farmId: farm.farmId,
          cattleId,
          healthCaseId,
          taskCode: `E2E-COURSE-TASK-${++seq}`,
          taskDate: new Date(),
          dueDateTime: new Date(),
          taskType: 'OBSERVATION',
          title: 'Check',
        },
      });
      return { healthCaseId, taskId: task.id };
    };
    const kept = await addStep(live);
    const onClosed = await addStep(closed);
    await addStep(sold);
    await post(`/health/cases/${onClosed.healthCaseId}/close`, {
      outcome: 'RECOVERED',
    }).expect(201);
    await prisma.cattle.update({
      where: { id: sold },
      data: { herdStatus: 'SOLD' },
    });

    const listed = await get(
      '/health/tasks?noPlan=true&statuses=PENDING&limit=100',
    ).expect(200);
    expect((listed.body.data as { id: string }[]).map((t) => t.id)).toEqual([
      kept.taskId,
    ]);
    const after = (await get('/health/summary').expect(200)).body.data.work;
    expect(count(after) - count(before)).toBe(1);
  });
});
