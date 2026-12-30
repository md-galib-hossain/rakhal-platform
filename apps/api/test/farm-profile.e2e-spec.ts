import request from 'supertest';
import sharp from 'sharp';
import { bearer, createTestApp, loginAs, TestContext } from './utils/e2e';
import type { AuthedUser } from './utils/e2e';
import { PrismaService } from '../src/core/database/prisma/prisma.service';

/** Own farm profile pictures: owner-only writes, served from `GET /settings/farm`. In-memory storage. */
interface Image {
  asset_id: string;
  thumb_url: string;
  full_url: string | null;
}
interface Profile {
  public_id: string;
  can_edit: boolean;
  logo: Image | null;
  cover: Image | null;
}

describe('Farm profile pictures (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let owner: AuthedUser;
  let manager: AuthedUser;
  let png: Buffer;
  let before: {
    logo: string | null;
    logoAssetId: string | null;
    coverAssetId: string | null;
  };
  const uploaded: string[] = [];

  const path = (suffix = '') => `${ctx.prefix}/settings/farm${suffix}`;
  const profile = async (user: AuthedUser) => {
    const res = await request(ctx.app.getHttpServer())
      .get(path())
      .set(...bearer(user))
      .expect(200);
    return (res.body as { data: Profile }).data;
  };
  const upload = (user: AuthedUser, kind: string, body: Buffer = png) =>
    request(ctx.app.getHttpServer())
      .post(path(`/${kind}`))
      .set(...bearer(user))
      .attach('file', body, { filename: 'p.png', contentType: 'image/png' });

  beforeAll(async () => {
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    manager = await loginAs(ctx, 'manager@demo.rakhal.test', 'ManagerPass123');
    png = await sharp({
      create: {
        width: 900,
        height: 300,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toBuffer();
    before = await prisma.farm.findUniqueOrThrow({
      where: { id: owner.farmId },
      select: { logo: true, logoAssetId: true, coverAssetId: true },
    });
  }, 30_000);

  afterAll(async () => {
    await prisma.farm.update({ where: { id: owner.farmId }, data: before });
    await prisma.mediaAsset.deleteMany({ where: { id: { in: uploaded } } });
    await ctx.app.close();
  });

  it.each(['logo', 'cover'])(
    'owner sets, replaces and removes the %s',
    async (kind) => {
      const key = kind as 'logo' | 'cover';
      const first = (await upload(owner, kind).expect(201)).body as {
        data: Image;
      };
      uploaded.push(first.data.asset_id);
      expect((await profile(owner))[key]?.asset_id).toBe(first.data.asset_id);

      const second = (await upload(owner, kind).expect(201)).body as {
        data: Image;
      };
      uploaded.push(second.data.asset_id);
      const old = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: first.data.asset_id },
      });
      expect(old.status).toBe('DELETED');

      await request(ctx.app.getHttpServer())
        .delete(path(`/${kind}`))
        .set(...bearer(owner))
        .expect(200);
      expect((await profile(owner))[key]).toBeNull();
    },
  );

  it('keeps the logo key reports read, without the farm id', async () => {
    const res = (await upload(owner, 'logo').expect(201)).body as {
      data: Image;
    };
    uploaded.push(res.data.asset_id);
    const farm = await prisma.farm.findUniqueOrThrow({
      where: { id: owner.farmId },
    });
    // Shown to other farms later, so the address must not carry the farm id (ADR-010).
    expect(farm.logo).toMatch(/^profile\/[^/]+\/full\.jpg$/);
  });

  it('only the owner can write; a manager sees the profile read-only', async () => {
    const seen = await profile(manager);
    expect(seen.can_edit).toBe(false);
    expect(seen.public_id).toMatch(/^F-/);
    await upload(manager, 'logo').expect(403);
    await request(ctx.app.getHttpServer())
      .delete(path('/cover'))
      .set(...bearer(manager))
      .expect(403);
  });

  it('rejects anonymous uploads and non-images', async () => {
    await request(ctx.app.getHttpServer())
      .post(path('/logo'))
      .attach('file', png, { filename: 'p.png', contentType: 'image/png' })
      .expect(401);
    await upload(owner, 'logo', Buffer.from('not an image')).expect(400);
  });
});
