import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { createTestApp, TestContext } from './utils/e2e';

/**
 * A cleanup filter holding `undefined` must not reach the database (see `utils/bulk-write-guard`).
 * Requires the dev stack up.
 */
describe('e2e bulk-write guard', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  const unset = undefined as unknown as string;
  // Matches no row, so a missing guard fails the test without deleting anything.
  const nobody = 'no-such-id';

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('refuses a deleteMany or updateMany whose filter holds undefined', () => {
    expect(() =>
      prisma.farmMember.deleteMany({ where: { id: nobody, userId: unset } }),
    ).toThrow('Refusing farmMember.deleteMany');
    expect(() =>
      prisma.farmMember.updateMany({
        where: { id: nobody, farm: { id: unset } },
        data: {},
      }),
    ).toThrow('Refusing farmMember.updateMany');
  });

  it('lets a bounded filter through', async () => {
    await expect(
      prisma.farmMember.deleteMany({ where: { userId: nobody } }),
    ).resolves.toEqual({ count: 0 });
  });
});
