import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

/**
 * Reproduction events → Activity Log (PRD §19). Heat, breeding, return-to-heat,
 * non-confirming diagnoses, abortion, dry-off and purchased-lactation intake
 * each write an immutable `BREEDING`/no-AQR-impact entry naming the cow and the
 * acting user. Entries are found by a per-cow unique tag so the shared,
 * hash-chained dev-DB log can't cause false matches.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Reproduction → Activity Log (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let ownerUserId: string;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();
  const run = Date.now();

  interface LogRow {
    eventTitle: string;
    actionDetails: string;
    module: string;
    actorId: string | null;
    aqrImpact: number | null;
  }

  async function expectEntry(
    eventTitle: string,
    tag: string,
    detailsContain?: string,
  ): Promise<LogRow> {
    const res = await request(server())
      .get(api('/activity-log?module=BREEDING&limit=100'))
      .set(...auth(owner))
      .expect(200);
    const row = (res.body.data as LogRow[]).find(
      (r) => r.eventTitle === eventTitle && r.actionDetails.includes(tag),
    );
    expect(row).toBeDefined();
    expect(row!.module).toBe('BREEDING');
    expect(row!.actorId).toBe(ownerUserId);
    expect(row!.aqrImpact ?? null).toBeNull();
    if (detailsContain) expect(row!.actionDetails).toContain(detailsContain);
    return row!;
  }

  async function createCow(label: string) {
    return prisma.cattle.create({
      data: {
        farmId: owner.farmId,
        tagNumber: `E2E-RAL-${label}-${run}`,
        gender: 'FEMALE',
        createdBy: ownerUserId,
      },
    });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    const user = await prisma.user.findFirstOrThrow({
      where: { email: 'owner@demo.rakhal.test' },
      select: { id: true },
    });
    ownerUserId = user.id;
  }, 30_000);

  afterAll(async () => {
    await ctx.app.close();
  });

  it('logs heat detection (manual resolution removed with the event API)', async () => {
    const cow = await createCow('HEAT');
    await request(server())
      .post(api('/reproduction/heat-events'))
      .set(...auth(owner))
      .send({
        cattleId: cow.id,
        heatDateTime: new Date().toISOString(),
        detectionMethod: 'VISUAL',
      })
      .expect(201);
    await expectEntry('Heat detected', cow.tagNumber, 'VISUAL');

    // T-20261209-galib-01: `POST /reproduction/heat-events/:id/resolve` was
    // removed with the unified events API (RAKHAL-484); the "Heat resolved"
    // entry therefore has no write path. OWNER-DECISION ITEM: re-introduce
    // manual heat resolution or accept the log-entry loss.
  });

  it('logs breeding and a NOT_PREGNANT diagnosis (return-to-heat removed with the event API)', async () => {
    const cow = await createCow('BREED');
    await request(server())
      .post(api('/reproduction/breeding-events'))
      .set(...auth(owner))
      .send({
        cattleId: cow.id,
        breedingDate: new Date().toISOString(),
        breedingMethod: 'NATURAL',
      })
      .expect(201);
    await expectEntry('Breeding recorded', cow.tagNumber, 'NATURAL');

    // T-20261209-galib-01: `POST /reproduction/breeding-events/:id/return-to-heat`
    // was removed with the unified events API (RAKHAL-484); the "Returned to
    // heat" entry has no write path. OWNER-DECISION ITEM.

    const cow2 = await createCow('DIAG');
    const b2 = await request(server())
      .post(api('/reproduction/breeding-events'))
      .set(...auth(owner))
      .send({
        cattleId: cow2.id,
        breedingDate: new Date().toISOString(),
        breedingMethod: 'NATURAL',
      })
      .expect(201);
    await request(server())
      .post(api('/reproduction/pregnancy-diagnoses'))
      .set(...auth(owner))
      .send({
        cattleId: cow2.id,
        breedingEventId: b2.body.data.id,
        diagnosisDate: new Date().toISOString(),
        result: 'NOT_PREGNANT',
        diagnosisMethod: 'PALPATION',
      })
      .expect(201);
    await expectEntry('Pregnancy diagnosis', cow2.tagNumber, 'NOT_PREGNANT');
  });

  it('logs dry-off and abortion (purchased-lactation route removed)', async () => {
    const cow = await createCow('LACT');
    // T-20261209-galib-01: `POST /reproduction/cattle/:id/purchased-lactation`
    // was removed (the service method `createPurchasedLactation` no longer
    // exists; intake now happens through cattle creation with the
    // `lactationIntake` fields), so the "Lactation started" leg is gone.
    // OWNER-DECISION ITEM.
    await request(server())
      .post(api(`/reproduction/cattle/${cow.id}/dry-off`))
      .set(...auth(owner))
      .send({})
      .expect(201);
    await expectEntry('Dry-off recorded', cow.tagNumber);

    await request(server())
      .post(api('/reproduction/abortion-events'))
      .set(...auth(owner))
      .send({
        cattleId: cow.id,
        abortionDate: new Date().toISOString(),
      })
      .expect(201);
    await expectEntry('Abortion recorded', cow.tagNumber);
  });

  it('does not log a rejected request', async () => {
    const cow = await createCow('REJECT');
    // T-20261209-galib-01: a first dry-off on a cow without an active
    // lactation is now accepted with a warning through the event API
    // (RAKHAL-481), so the rejected-request leg is a repeat dry-off ("already
    // has an open dry period" still 400s). The successful first attempt logs
    // exactly one entry; the rejected second one must not log anything.
    await request(server())
      .post(api(`/reproduction/cattle/${cow.id}/dry-off`))
      .set(...auth(owner))
      .send({})
      .expect(201);
    await request(server())
      .post(api(`/reproduction/cattle/${cow.id}/dry-off`))
      .set(...auth(owner))
      .send({})
      .expect(400);
    const res = await request(server())
      .get(api('/activity-log?module=BREEDING&limit=100'))
      .set(...auth(owner))
      .expect(200);
    expect(
      (res.body.data as LogRow[]).filter((r) =>
        r.actionDetails.includes(cow.tagNumber),
      ),
    ).toHaveLength(1);
  });
});
