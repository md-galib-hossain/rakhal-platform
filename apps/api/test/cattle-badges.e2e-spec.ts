import request from 'supertest';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import {
  bearer,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';

/**
 * Which earned badges an animal shows. Runs on its own farms, deleted afterwards. Requires the dev stack up and
 * `pnpm seed` (plans).
 */
describe('Cattle badges (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let mine: ThrowawayOwner;
  let rival: ThrowawayOwner;
  let dam: string;
  let calf: string;

  const api = () => request(ctx.app.getHttpServer());
  const get = (path: string, who = mine) =>
    api()
      .get(`${ctx.prefix}${path}`)
      .set(...bearer(who.owner));
  const put = (path: string, body: object, who = mine) =>
    api()
      .put(`${ctx.prefix}${path}`)
      .set(...bearer(who.owner))
      .send(body);

  async function animal(name: string, motherId?: string) {
    const { id } = await prisma.cattle.create({
      data: {
        farmId: mine.farmId,
        name,
        tagNumber: `E2E-BADGE-${name}`,
        gender: 'FEMALE',
        createdBy: mine.userId,
        motherId,
      },
      select: { id: true },
    });
    return id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    mine = await createThrowawayOwner(ctx, prisma, 'E2E badges');
    rival = await createThrowawayOwner(ctx, prisma, 'E2E badges rival');
    dam = await animal('dam');
    calf = await animal('calf', dam);
    const badge = (code: string, subjectKey: string, earnedAt: string) => ({
      farmId: mine.farmId,
      cattleId: dam,
      code,
      subjectKey,
      earnedAt: new Date(earnedAt),
    });
    await prisma.ratingBadge.createMany({
      data: [
        badge('HEALTHY_90', dam, '2026-01-10T00:00:00Z'),
        badge('TOP_MILKER', '2026-01', '2026-02-01T00:00:00Z'),
        badge('TOP_MILKER', '2026-02', '2026-03-01T00:00:00Z'),
      ],
    });
  });

  afterAll(async () => {
    for (const who of [mine, rival]) {
      if (!who?.farmId) continue;
      await prisma.cattle.updateMany({
        where: { farmId: who.farmId },
        data: { motherId: null },
      });
      await deleteThrowawayOwner(prisma, who);
    }
    await ctx?.app.close();
  });

  it('lists what was earned, once per badge, all shown by default', async () => {
    const res = await get(`/cattle/${dam}/badges`).expect(200);
    expect(res.body.data.badges).toEqual([
      {
        code: 'TOP_MILKER',
        earned_at: '2026-03-01T00:00:00.000Z',
        times: 2,
        shown: true,
      },
      {
        code: 'HEALTHY_90',
        earned_at: '2026-01-10T00:00:00.000Z',
        times: 1,
        shown: true,
      },
    ]);
  });

  it('hides a badge everywhere the animal is shown, and shows it again', async () => {
    const before = await prisma.cattle.findUniqueOrThrow({
      where: { id: dam },
      select: { updatedAt: true },
    });
    const res = await put(`/cattle/${dam}/badges`, {
      hiddenCodes: ['TOP_MILKER'],
    }).expect(200);
    expect(
      res.body.data.badges.map((b: { shown: boolean }) => b.shown),
    ).toEqual([false, true]);
    // Choosing badges is not an edit of the animal.
    const after = await prisma.cattle.findUniqueOrThrow({
      where: { id: dam },
      select: { updatedAt: true },
    });
    expect(after.updatedAt).toEqual(before.updatedAt);

    const list = await get('/cattle').expect(200);
    const codes = Object.fromEntries(
      list.body.data.map((c: { id: string; badge_codes: string[] }) => [
        c.id,
        c.badge_codes,
      ]),
    );
    expect(codes[dam]).toEqual(['HEALTHY_90']);
    expect(codes[calf]).toEqual([]);

    for (const path of [`/cattle/${dam}`, `/cattle/${dam}/profile`]) {
      const one = await get(path).expect(200);
      expect(one.body.data.badge_codes).toEqual(['HEALTHY_90']);
    }
    const pedigree = await get(`/cattle/${calf}/pedigree`).expect(200);
    expect(pedigree.body.data.dam.badge_codes).toEqual(['HEALTHY_90']);
    expect(pedigree.body.data.self.badge_codes).toEqual([]);
    const tree = await get(`/cattle/${calf}/ancestry`).expect(200);
    expect(tree.body.data.mother.badge_codes).toEqual(['HEALTHY_90']);

    await put(`/cattle/${dam}/badges`, { hiddenCodes: [] }).expect(200);
    const again = await get(`/cattle/${dam}`).expect(200);
    expect(again.body.data.badge_codes).toEqual(['TOP_MILKER', 'HEALTHY_90']);
    // Only a repeated badge carries a count.
    expect(again.body.data.badge_times).toEqual({ TOP_MILKER: 2 });
    const family = await get(`/cattle/${calf}/pedigree`).expect(200);
    expect(family.body.data.dam.badge_times).toEqual({ TOP_MILKER: 2 });
    const all = await get('/cattle').expect(200);
    expect(
      all.body.data.find((c: { id: string }) => c.id === dam).badge_times,
    ).toEqual({ TOP_MILKER: 2 });
  });

  it('rejects codes an animal cannot have, repeats and a missing list', async () => {
    for (const body of [
      { hiddenCodes: ['STREAK_7'] },
      { hiddenCodes: ['TOP_MILKER', 'TOP_MILKER'] },
      {},
      { hiddenCodes: [], shown: true },
    ])
      await put(`/cattle/${dam}/badges`, body).expect(400);
  });

  it('keeps one farm out of another farm’s animals', async () => {
    await get(`/cattle/${dam}/badges`, rival).expect(404);
    await put(
      `/cattle/${dam}/badges`,
      { hiddenCodes: ['HEALTHY_90'] },
      rival,
    ).expect(404);
    const res = await get(`/cattle/${dam}/badges`).expect(200);
    expect(res.body.data.badges.every((b: { shown: boolean }) => b.shown)).toBe(
      true,
    );
  });
});
