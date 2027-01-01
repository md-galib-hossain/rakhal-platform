import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  AuthedUser,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  loginAs,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

/**
 * Healthcare work screen: `GET /health/summary`, `GET /health/withholding`, `GET /health/rounds` by urgency,
 * grid column due counts and `POST /health/rounds/:key/record`.
 *
 * Runs on its own throwaway farm, so counts are exact. Requires the dev stack up + `pnpm seed` (units, demo users).
 */
describe('Health — work routes', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let t: ThrowawayOwner;
  let demo: AuthedUser;
  let seq = 0;

  const DAY = 24 * 60 * 60 * 1000;
  const inDays = (n: number) => new Date(Date.now() + n * DAY);
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const unique = () => `${Date.now()}-${(seq += 1)}`;
  const post = (path: string, body: object = {}, user: AuthedUser = t.owner) =>
    request(ctx.app.getHttpServer())
      .post(api(path))
      .set('Authorization', `Bearer ${user.token}`)
      .send(body);
  const get = (path: string, user: AuthedUser = t.owner) =>
    request(ctx.app.getHttpServer())
      .get(api(path))
      .set('Authorization', `Bearer ${user.token}`);
  const data = async <T>(path: string): Promise<T> =>
    (await get(path).expect(200)).body.data as T;

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    t = await createThrowawayOwner(ctx, prisma, `E2E Work Routes ${unique()}`);
    demo = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
  }, 30_000);

  afterAll(async () => {
    if (t) await deleteThrowawayOwner(prisma, t);
    await ctx.app.close();
  });

  async function createCows(count: number, extra: object = {}) {
    const cows: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const cow = await prisma.cattle.create({
        data: {
          farmId: t.farmId,
          tagNumber: `E2E-WORK-${unique()}`,
          gender: 'FEMALE',
          createdBy: t.userId,
          ...extra,
        },
      });
      cows.push(cow.id);
    }
    return cows;
  }

  async function createMedicine(currentStock: number) {
    const med = await prisma.medicine.create({
      data: {
        farmId: t.farmId,
        name: `E2E Work Medicine ${unique()}`,
        type: 'LIQUID',
        category: 'ANTIPARASITIC',
        unitId: 'unit_bottle',
        currentStock,
        costPerUnit: 2,
        milkWithdrawalDays: 3,
        purchaseDate: new Date(),
        expiryDate: inDays(365),
        createdBy: t.userId,
      },
    });
    return med.id;
  }

  /** A protocol applied through the API, as one round; step due dates are then moved by the test. */
  async function applyRound(
    category: 'TREATMENT' | 'DEWORMING',
    cattleIds: string[],
    medicineId?: string,
  ) {
    const plan = await post('/health/plans', {
      name: `E2E Work Plan ${unique()}`,
      category,
      planType: category === 'TREATMENT' ? 'MEDICAL' : 'PREVENTION',
      steps: [
        {
          dayNumber: 1,
          title: 'Dose',
          actionType: medicineId ? 'DEWORMING' : 'OBSERVATION',
          ...(medicineId
            ? { medicineId, doseAmount: 5, doseUnit: 'ml', route: 'ORAL' }
            : {}),
        },
        { dayNumber: 20, title: 'Booster', actionType: 'OBSERVATION' },
      ],
    }).expect(201);
    const planId = plan.body.data.id as string;
    await post(`/health/plans/${planId}/apply`, { cattleIds }).expect(201);
    const rounds = await data<{ roundKey: string }[]>(
      `/health/rounds?healthPlanId=${planId}`,
    );
    expect(rounds).toHaveLength(1);
    return { planId, roundKey: rounds[0].roundKey };
  }

  const moveStep = (planId: string, stepNumber: number, due: Date) =>
    prisma.healthTask.updateMany({
      where: { farmId: t.farmId, healthPlanId: planId, stepNumber },
      data: { dueDateTime: due, taskDate: due },
    });

  interface Round {
    roundKey: string;
  }
  interface Grid {
    columns: { key: string; dueCount: number }[];
  }
  interface Recorded {
    recorded: number;
    alreadyDone: number;
    failed: { taskId: string; cattleId: string; message: string }[];
    remaining: number;
  }
  const record = async (roundKey: string, body: object) =>
    (await post(`/health/rounds/${roundKey}/record`, body).expect(200)).body
      .data as Recorded;

  it('orders and filters rounds by urgency across pages', async () => {
    const keys: Record<string, string> = {};
    for (const [name, days] of [
      ['later', 6],
      ['today', 0],
      ['lateNew', -2],
      ['lateOld', -5],
    ] as const) {
      const round = await applyRound('DEWORMING', await createCows(1));
      await moveStep(round.planId, 1, inDays(days));
      await moveStep(round.planId, 2, inDays(30));
      keys[name] = round.roundKey;
    }

    const seen: string[] = [];
    let cursor = '';
    do {
      const res = await get(
        `/health/rounds?sort=urgency&limit=1${cursor ? `&cursor=${cursor}` : ''}`,
      ).expect(200);
      seen.push(...(res.body.data as Round[]).map((r) => r.roundKey));
      cursor = res.body.meta.hasNextPage ? res.body.meta.endCursor : '';
    } while (cursor);
    expect(seen).toEqual([keys.lateOld, keys.lateNew, keys.today, keys.later]);

    for (const [bucket, expected] of [
      ['late', [keys.lateOld, keys.lateNew]],
      ['today', [keys.today]],
      ['later', [keys.later]],
    ] as const) {
      const rows = await data<Round[]>(
        `/health/rounds?sort=urgency&bucket=${bucket}`,
      );
      expect(rows.map((r) => r.roundKey)).toEqual(expected);
    }
    await get('/health/rounds?bucket=soon').expect(400);

    // one loose late step, and one loose future step, on a case with no protocol
    const [sick] = await createCows(1);
    const healthCase = await prisma.healthCase.create({
      data: {
        farmId: t.farmId,
        cattleId: sick,
        caseCode: `HC-WORK-${unique()}`,
        careType: 'CURATIVE',
        priority: 'LOW',
        status: 'ACTIVE',
        reportedBy: t.userId,
      },
    });
    for (const days of [-1, 4]) {
      await prisma.healthTask.create({
        data: {
          farmId: t.farmId,
          cattleId: sick,
          healthCaseId: healthCase.id,
          taskCode: `WORK-${unique()}`,
          taskDate: inDays(days),
          dueDateTime: inDays(days),
          taskType: 'OBSERVATION',
          title: 'Look again',
        },
      });
    }

    const summary = await data<{ herd: { animals: number } }>(
      '/health/summary',
    );
    const { animals } = summary.herd;
    expect(summary).toEqual({
      sick: { cases: 1, animals: 1 },
      herd: {
        animals,
        healthy: animals - 1,
        healthyPct: Math.round(((animals - 1) / animals) * 100),
      },
      // The earlier tests leave deworming courses running; none of them is a vaccine.
      due: expect.objectContaining({ vaccination: 0 }) as object,
      work: { late: 3, today: 1, later: 2 },
      withholding: { animals: 0, milk: 0, meat: 0 },
    });
  }, 60_000);

  it('counts vaccinations late or due within a week, and this month on the dashboard', async () => {
    const before = await data<{ due: { vaccination: number } }>(
      '/health/summary',
    );
    const [late, soon, far] = await createCows(3);
    for (const [cattleId, days] of [
      [late, -2],
      [soon, 5],
      [far, 30],
    ] as const) {
      await prisma.healthTask.create({
        data: {
          farmId: t.farmId,
          cattleId,
          taskCode: `WORK-${unique()}`,
          taskDate: inDays(days),
          dueDateTime: inDays(days),
          taskType: 'VACCINATION',
          title: 'Vaccine',
        },
      });
    }

    const after = await data<{ due: { vaccination: number } }>(
      '/health/summary',
    );
    expect(after.due.vaccination - before.due.vaccination).toBe(2);

    const dashboard = await data<{ month: object }>('/health/dashboard');
    expect(dashboard.month).toEqual({
      newCases: expect.any(Number),
      recovered: expect.any(Number),
      deaths: expect.any(Number),
      cost: expect.any(Number),
    });
  }, 60_000);

  it('records a whole step, carries on past a stock shortage and is safe to retry', async () => {
    const cows = await createCows(62);
    // 5 per animal: enough for 55 of the 60 that are not excluded
    const medicineId = await createMedicine(275);
    const { planId, roundKey } = await applyRound(
      'DEWORMING',
      cows,
      medicineId,
    );
    await moveStep(planId, 1, inDays(0));

    const grid = await data<Grid>(`/health/rounds/${roundKey}/grid?limit=1`);
    expect(grid.columns.map((c) => c.dueCount)).toEqual([62, 0]);

    await post(`/health/rounds/${roundKey}/record`, {
      columnKey: 'nope',
    }).expect(400);
    await post(
      `/health/rounds/${roundKey}/record`,
      { columnKey: 's1' },
      demo,
    ).expect(404);
    // a step that is not due yet is left alone
    expect(await record(roundKey, { columnKey: 's2' })).toEqual({
      recorded: 0,
      alreadyDone: 0,
      failed: [],
      remaining: 0,
    });

    const excludeCattleIds = cows.slice(0, 2);
    const first = await record(roundKey, { columnKey: 's1', excludeCattleIds });
    expect(first).toMatchObject({
      recorded: 55,
      alreadyDone: 0,
      remaining: 5,
    });
    expect(first.failed).toHaveLength(5);
    expect(first.failed[0].message).toEqual(expect.any(String));
    const logs = () =>
      prisma.treatmentLog.count({ where: { farmId: t.farmId, medicineId } });
    expect(await logs()).toBe(55);

    await prisma.medicine.update({
      where: { id: medicineId },
      data: { currentStock: 100 },
    });
    await prisma.medicineBatch.updateMany({
      where: { farmId: t.farmId, medicineId },
      data: { currentStock: 100 },
    });
    const second = await record(roundKey, {
      columnKey: 's1',
      excludeCattleIds,
    });
    expect(second).toEqual({
      recorded: 5,
      alreadyDone: 55,
      failed: [],
      remaining: 0,
    });
    expect(await logs()).toBe(60);
    expect(
      (await prisma.medicine.findUniqueOrThrow({ where: { id: medicineId } }))
        .currentStock,
    ).toBe(75);
    expect(
      await record(roundKey, { columnKey: 's1', excludeCattleIds }),
    ).toEqual({ recorded: 0, alreadyDone: 60, failed: [], remaining: 0 });

    expect(
      await data<{ withholding: object }>('/health/summary'),
    ).toMatchObject({ withholding: { animals: 60, milk: 60, meat: 0 } });
  }, 180_000);

  it('records a treatment round and a step with no medicine', async () => {
    const medicineId = await createMedicine(100);
    for (const medicine of [medicineId, undefined]) {
      const cows = await createCows(2);
      const { planId, roundKey } = await applyRound(
        'TREATMENT',
        cows,
        medicine,
      );
      await moveStep(planId, 1, inDays(-2));
      expect(await record(roundKey, { columnKey: 's1' })).toEqual({
        recorded: 2,
        alreadyDone: 0,
        failed: [],
        remaining: 0,
      });
      expect(
        await prisma.healthTask.count({
          where: {
            farmId: t.farmId,
            healthPlanId: planId,
            status: 'COMPLETED',
          },
        }),
      ).toBe(2);
    }
    expect(
      (await prisma.medicine.findUniqueOrThrow({ where: { id: medicineId } }))
        .currentStock,
    ).toBe(90);
  }, 60_000);

  it('lists held animals, recovered ones too, until released', async () => {
    await prisma.safetyWithdrawal.updateMany({
      where: { farmId: t.farmId },
      data: { status: 'RELEASED' },
    });
    const [recovered, meatOnly, released] = await createCows(3);
    const [sold] = await createCows(1, { herdStatus: 'SOLD' });

    async function hold(
      cattleId: string,
      until: { milk?: number; meat?: number },
      status: 'ACTIVE' | 'READY_FOR_RELEASE' | 'RELEASED' = 'ACTIVE',
    ) {
      const healthCase = await prisma.healthCase.create({
        data: {
          farmId: t.farmId,
          cattleId,
          caseCode: `HC-HOLD-${unique()}`,
          careType: 'CURATIVE',
          priority: 'LOW',
          status: 'CLOSED',
          reportedBy: t.userId,
        },
      });
      const log = await prisma.treatmentLog.create({
        data: {
          farmId: t.farmId,
          cattleId,
          healthCaseId: healthCase.id,
          administeredAt: inDays(-10),
          administeredBy: t.userId,
        },
      });
      const row = await prisma.safetyWithdrawal.create({
        data: {
          farmId: t.farmId,
          cattleId,
          healthCaseId: healthCase.id,
          treatmentLogId: log.id,
          milkWithdrawalUntil: until.milk ? inDays(until.milk) : null,
          meatWithdrawalUntil: until.meat ? inDays(until.meat) : null,
          status,
        },
      });
      return row.id;
    }

    const past = await hold(recovered, { milk: -1 }, 'READY_FOR_RELEASE');
    const past2 = await hold(recovered, { milk: -2 });
    await hold(meatOnly, { meat: 9 });
    await hold(released, { milk: 3 }, 'RELEASED');
    await hold(sold, { milk: 3 });

    interface Held {
      cattle: { id: string };
      milkHeld: boolean;
      meatHeld: boolean;
      releasable: boolean;
      meatUntil: string | null;
      withdrawalIds: string[];
    }
    const all = await data<Held[]>('/health/withholding');
    expect(all.map((a) => a.cattle.id)).toEqual([recovered, meatOnly]);
    expect(all[0]).toMatchObject({
      milkHeld: true,
      meatHeld: false,
      meatUntil: null,
      releasable: true,
    });
    expect([...all[0].withdrawalIds].sort()).toEqual([past, past2].sort());
    expect(all[1]).toMatchObject({ meatHeld: true, releasable: false });

    const page = await get('/health/withholding?limit=1').expect(200);
    const next = await data<Held[]>(
      `/health/withholding?limit=1&cursor=${page.body.meta.endCursor}`,
    );
    expect(next.map((a) => a.cattle.id)).toEqual([meatOnly]);
    for (const [kind, id] of [
      ['milk', recovered],
      ['meat', meatOnly],
    ]) {
      const rows = await data<Held[]>(`/health/withholding?kind=${kind}`);
      expect(rows.map((a) => a.cattle.id)).toEqual([id]);
    }
    expect(
      await data<{ withholding: object }>('/health/summary'),
    ).toMatchObject({ withholding: { animals: 2, milk: 1, meat: 1 } });

    const others = (
      await get('/health/withholding?limit=100', demo).expect(200)
    ).body.data as Held[];
    expect(others.map((a) => a.cattle.id)).not.toContain(recovered);
  }, 30_000);
});
