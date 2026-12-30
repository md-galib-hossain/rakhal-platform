import request from 'supertest';
import sharp from 'sharp';
import {
  bearer,
  createTestApp,
  createThrowawayOwner,
  deleteThrowawayOwner,
  TestContext,
  ThrowawayOwner,
} from './utils/e2e';
import { env } from '../src/core/config/env';
import { PrismaService } from '../src/core/database/prisma/prisma.service';

/** Follow and sharing between farms (ADR-010). Two disposable farms; in-memory storage. */
describe('Farm profile social (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  let farm: ThrowawayOwner;
  let viewer: ThrowawayOwner;
  let publicId: string;
  const flag = env.FARM_PROFILE_SOCIAL_ENABLED;

  const url = (path: string) => `${ctx.prefix}/farm-profiles${path}`;
  const call = (
    who: ThrowawayOwner,
    method: 'get' | 'put' | 'delete' | 'post',
    path: string,
  ) =>
    request(ctx.app.getHttpServer())
      [method](url(path))
      .set(...bearer(who.owner));
  const share = (body: object) => call(farm, 'put', '/mine/sharing').send(body);
  const view = async () =>
    (
      (await call(viewer, 'get', `/${publicId}`).expect(200)).body as {
        data: Record<string, unknown>;
      }
    ).data;

  beforeAll(async () => {
    env.FARM_PROFILE_SOCIAL_ENABLED = true;
    ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    farm = await createThrowawayOwner(ctx, prisma, 'E2E Social Farm');
    viewer = await createThrowawayOwner(ctx, prisma, 'E2E Social Viewer');
    publicId = (
      await prisma.farm.findUniqueOrThrow({
        where: { id: farm.farmId },
        select: { publicId: true },
      })
    ).publicId;
  }, 60_000);

  afterAll(async () => {
    env.FARM_PROFILE_SOCIAL_ENABLED = flag;
    if (farm) {
      await prisma.mediaAsset.deleteMany({ where: { farmId: farm.farmId } });
      await deleteThrowawayOwner(prisma, farm);
    }
    if (viewer) await deleteThrowawayOwner(prisma, viewer);
    await ctx?.app.close();
  });

  it('answers 404 everywhere while the feature is off', async () => {
    env.FARM_PROFILE_SOCIAL_ENABLED = false;
    await call(farm, 'get', '/mine/sharing').expect(404);
    await call(viewer, 'get', `/${publicId}`).expect(404);
    env.FARM_PROFILE_SOCIAL_ENABLED = true;
  });

  it('hides a farm until the owner accepts and publishes', async () => {
    await call(viewer, 'get', `/${publicId}`).expect(404);
    await share({ published: true }).expect(400);
    await share({
      published: true,
      accept_data_visibility_terms: true,
    }).expect(200);
    const body = await view();
    expect(body).toMatchObject({
      public_id: publicId,
      followers: 0,
      is_following: false,
      rank: null,
      achievements: null,
      animals: null,
      milk: null,
      kpis: null,
    });
    expect(JSON.stringify(body)).not.toContain(farm.farmId);
  });

  it('rejects null switches and hides a farm that accepted older terms', async () => {
    await share({ share_milk: null }).expect(400);
    const where = { farmId: farm.farmId };
    await prisma.farmProfile.update({ where, data: { consentVersion: 0 } });
    await call(viewer, 'get', `/${publicId}`).expect(404);
    await share({ published: true, accept_data_visibility_terms: true }).expect(
      200,
    );
  });

  it('shows only the parts the owner turned on', async () => {
    await share({ share_milk: true, share_achievements: true }).expect(200);
    const body = await view();
    expect(body.milk).toEqual([]);
    expect(body.achievements).toEqual([]);
    expect(body.animals).toBeNull();
    expect(body.rank).toBeNull();
  });

  it('serves pictures without the farm id in the address', async () => {
    const png = await sharp({
      create: { width: 60, height: 60, channels: 3, background: '#123456' },
    })
      .png()
      .toBuffer();
    await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/settings/farm/logo`)
      .set(...bearer(farm.owner))
      .attach('file', png, { filename: 'l.png', contentType: 'image/png' })
      .expect(201);
    const logo = (await view()).logo as { thumb_url: string };
    expect(logo.thumb_url).toContain('profile/');
    expect(logo.thumb_url).not.toContain(farm.farmId);
  });

  it('follows, lists and unfollows', async () => {
    await call(farm, 'put', `/${publicId}/follow`).expect(400);
    await call(viewer, 'put', `/${publicId}/follow`).expect(200);
    await call(viewer, 'put', `/${publicId}/follow`).expect(200);
    expect(await view()).toMatchObject({ followers: 1, is_following: true });
    const list = await call(viewer, 'get', '/following').expect(200);
    expect(list.body).toMatchObject({ data: [{ public_id: publicId }] });
    await call(viewer, 'delete', `/${publicId}/follow`).expect(200);
    expect(await view()).toMatchObject({ followers: 0, is_following: false });
  });

  it('keeps a blocked follower out, also after unfollow', async () => {
    await call(viewer, 'put', `/${publicId}/follow`).expect(200);
    const res = await call(farm, 'get', '/mine/followers').expect(200);
    const [follower] = (
      res.body as { data: { id: string; name: string; blocked: boolean }[] }
    ).data;
    expect(Object.keys(follower).sort()).toEqual([
      'blocked',
      'followed_at',
      'id',
      'name',
    ]);
    // Another farm cannot block someone else's follower.
    await call(viewer, 'put', `/mine/followers/${follower.id}/block`).expect(
      404,
    );
    await call(farm, 'put', `/mine/followers/${follower.id}/block`).expect(200);
    await call(viewer, 'get', `/${publicId}`).expect(404);
    await call(viewer, 'delete', `/${publicId}/follow`).expect(200);
    await call(viewer, 'put', `/${publicId}/follow`).expect(404);
  });

  it('disappears when unpublished or taken down', async () => {
    await call(farm, 'delete', '/mine/followers/none/block').expect(404);
    await prisma.farmFollow.deleteMany({ where: { farmId: farm.farmId } });
    await prisma.farmProfile.update({
      where: { farmId: farm.farmId },
      data: { blockedAt: new Date() },
    });
    await call(viewer, 'get', `/${publicId}`).expect(404);
    await prisma.farmProfile.update({
      where: { farmId: farm.farmId },
      data: { blockedAt: null },
    });
    await share({ published: false }).expect(200);
    await call(viewer, 'get', `/${publicId}`).expect(404);
  });
});
