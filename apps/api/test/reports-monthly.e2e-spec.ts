import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { ReportGenerationService } from '../src/modules/reports/application/pipeline/report-generation.service';
import { REPORT_QUEUE } from '../src/modules/reports/application/ports/report-ports';
import { SubscriptionAccessService } from '../src/modules/subscription/application/services/subscription-access.service';
import {
  bearer,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  loginAs,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

const FARM_NAME = 'E2E Reports Monthly Farm';

/**
 * `GET /reports/months` + `POST /reports/monthly`. A throwaway Pro farm, a no-op queue (generation is
 * run by hand through `ReportGenerationService`, with the real compute, renderer and storage).
 * Requires the dev stack (Postgres + Redis) up + `pnpm seed`.
 */
describe('Monthly reports API (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let farm: ThrowawayOwner;
  const enqueued: string[] = [];

  const api = (p: string) => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const open = (month: unknown) =>
    request(server())
      .post(api('/reports/monthly'))
      .set(...bearer(farm.owner))
      .send({ month });
  const listMonths = async () => {
    const res = await request(server())
      .get(api('/reports/months'))
      .set(...bearer(farm.owner))
      .expect(200);
    return res.body.data.items as Array<{
      month: string;
      report: { id: string; status: string } | null;
    }>;
  };
  /** `YYYY-MM`, `back` months before the current Dhaka month. */
  const monthBack = (back: number) => {
    const local = new Date(Date.now() + 6 * 3_600_000);
    return new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - back, 1),
    )
      .toISOString()
      .slice(0, 7);
  };

  const purge = async () => {
    const stale = await prisma.farm.findMany({
      where: { name: FARM_NAME },
      select: { id: true, ownerId: true },
    });
    for (const f of stale) {
      await prisma.report.deleteMany({ where: { farmId: f.id } });
      await prisma.farmSubscription.deleteMany({ where: { farmId: f.id } });
      await prisma.breed.deleteMany({ where: { farmId: f.id } });
      await deleteThrowawayOwner(prisma, { userId: f.ownerId, farmId: f.id });
    }
  };

  beforeAll(async () => {
    ctx = await createTestApp({
      configure: (builder) =>
        builder.overrideProvider(REPORT_QUEUE).useValue({
          enqueue: (id: string) => {
            enqueued.push(id);
            return Promise.resolve();
          },
        }),
    });
    prisma = ctx.app.get(PrismaService);
    await purge();
    farm = await createThrowawayOwner(ctx, prisma, FARM_NAME);
    await prisma.farm.update({
      where: { id: farm.farmId },
      data: { createdAt: new Date(`${monthBack(3)}-10T00:00:00Z`) },
    });
    const pro = await prisma.subscriptionPlan.findFirstOrThrow({
      where: { name: 'Pro' },
      select: { id: true },
    });
    await prisma.farmSubscription.updateMany({
      where: { farmId: farm.farmId },
      data: { subscriptionPlanId: pro.id, status: 'ACTIVE', expiresAt: null },
    });
    await ctx.app.get(SubscriptionAccessService).invalidateFarm(farm.farmId);
  }, 60_000);

  afterAll(async () => {
    if (prisma) await purge();
    await ctx?.app.close();
  }, 60_000);

  it('lists the finished months since the farm was created, all empty', async () => {
    expect(await listMonths()).toEqual(
      [1, 2, 3].map((back) => ({ month: monthBack(back), report: null })),
    );
  });

  it('rejects the running, a future, a pre-farm and a malformed month', async () => {
    for (const month of [
      monthBack(0),
      monthBack(-1),
      monthBack(4),
      '2026-13',
    ]) {
      const res = await open(month).expect(400);
      expect(res.body.details.reason).toBe('REPORT_INVALID_PERIOD');
    }
    await open(undefined).expect(400);
  });

  it('two concurrent requests make one report; the next one returns it', async () => {
    const month = monthBack(1);
    const [a, b] = await Promise.all([open(month), open(month)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.data.report.id).toBe(b.body.data.report.id);
    const again = await open(month).expect(200);
    expect(again.body.data.created).toBe(false);
    expect(again.body.data.report).toMatchObject({
      id: a.body.data.report.id,
      type: 'MONTHLY',
      origin: 'ON_DEMAND',
      status: 'QUEUED',
      includesFinance: true,
      period: { startDate: `${month}-01`, timezone: 'Asia/Dhaka' },
    });
    expect(enqueued).toHaveLength(1);
    expect((await listMonths())[0].report?.id).toBe(a.body.data.report.id);
  });

  it('generates a PDF and serves the monthly payload', async () => {
    const id = enqueued[0];
    const outcome = await ctx.app
      .get(ReportGenerationService, { strict: false })
      .process(id, { attemptsMade: 0, maxAttempts: 1 });
    expect(outcome.status).toBe('completed');
    const res = await request(server())
      .get(api(`/reports/${id}`))
      .set(...bearer(farm.owner))
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'COMPLETED', hasPdf: true });
    expect(res.body.data.payload.reportType).toBe('MONTHLY');
    // The web renders this shape; printed for the handover when asked.
    if (process.env.PRINT_REPORT_PAYLOAD) {
      process.stdout.write(`${JSON.stringify(res.body.data)}\n`);
    }
  }, 60_000);

  it('refresh makes a new report over a finished one, and only one while it is in flight', async () => {
    const month = monthBack(1);
    const oldId = enqueued[0];
    const refresh = () =>
      request(server())
        .post(api('/reports/monthly'))
        .set(...bearer(farm.owner))
        .send({ month, refresh: true });
    const first = await refresh().expect(201);
    const newId = first.body.data.report.id as string;
    expect(newId).not.toBe(oldId);
    const second = await refresh().expect(200);
    expect(second.body.data).toMatchObject({
      created: false,
      report: { id: newId },
    });
    expect((await listMonths())[0].report?.id).toBe(newId);
    expect((await open(month).expect(200)).body.data.report.id).toBe(newId);
    expect(await prisma.report.count({ where: { id: oldId } })).toBe(1);
    // Free the in-flight slot for the tests below.
    await prisma.report.update({
      where: { id: newId },
      data: { status: 'COMPLETED' },
    });
  });

  it('a FAILED report does not block: a new row is made and listed', async () => {
    const month = monthBack(2);
    const first = await open(month).expect(201);
    const firstId = first.body.data.report.id as string;
    await prisma.report.update({
      where: { id: firstId },
      data: { status: 'FAILED', errorCategory: 'GENERATION_FAILED' },
    });
    const second = await open(month).expect(201);
    expect(second.body.data.report.id).not.toBe(firstId);
    expect((await listMonths())[1].report).toMatchObject({
      id: second.body.data.report.id,
      status: 'QUEUED',
    });
  });

  it('a finance-free report is absent to a finance reader, who gets a finance one', async () => {
    const month = monthBack(3);
    const template = await prisma.reportTemplateVersion.findFirstOrThrow({
      where: { type: 'MONTHLY' },
      orderBy: { version: 'desc' },
      select: { id: true },
    });
    const plain = await prisma.report.create({
      data: {
        farmId: farm.farmId,
        origin: 'ON_DEMAND',
        type: 'MONTHLY',
        templateVersionId: template.id,
        periodStart: new Date(`${month}-01T00:00:00Z`),
        periodEnd: new Date(`${month}-28T00:00:00Z`),
        periodStartDate: `${month}-01`,
        periodEndDate: `${month}-28`,
        timezone: 'Asia/Dhaka',
        scope: { kind: 'ALL_ELIGIBLE' },
        selectedMetricIds: ['milk.total_yield'],
        includesFinance: false,
        status: 'COMPLETED',
      },
    });
    expect((await listMonths())[2].report).toBeNull();

    const made = await open(month).expect(201);
    expect(made.body.data.report.id).not.toBe(plain.id);
    expect(made.body.data.report.includesFinance).toBe(true);
    expect((await listMonths())[2].report?.id).toBe(made.body.data.report.id);
  });

  it('a worker is refused', async () => {
    const worker = await loginAs(
      ctx,
      'worker@demo.rakhal.test',
      'WorkerPass123',
    );
    await request(server())
      .get(api('/reports/months'))
      .set(...bearer(worker))
      .expect(403);
    await request(server())
      .post(api('/reports/monthly'))
      .set(...bearer(worker))
      .send({ month: monthBack(1) })
      .expect(403);
  });
});
