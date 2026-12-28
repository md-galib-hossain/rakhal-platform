import request from 'supertest';
import { AuthedUser, createTestApp, loginAs, TestContext } from './utils/e2e';

/**
 * Scoreboard (§18) on the seeded Demo Farm: RBAC (view = Owner/Manager `scoreboard.read`, join/leave = Owner only
 * `scoreboard.join`). Rankings, consent, plan gate, privacy and badges: `aqr-rating.e2e-spec.ts`.
 *
 * Requires the dev stack up + `pnpm seed`.
 */
describe('Scoreboard (e2e)', () => {
  let ctx: TestContext;
  let owner: AuthedUser;
  let manager: AuthedUser;
  let worker: AuthedUser;

  const auth = (u: AuthedUser): [string, string] => [
    'Authorization',
    `Bearer ${u.token}`,
  ];
  const api = (p: string): string => `${ctx.prefix}${p}`;
  const server = () => ctx.app.getHttpServer();

  beforeAll(async () => {
    ctx = await createTestApp();
    owner = await loginAs(ctx, 'owner@demo.rakhal.test', 'DemoPass123');
    manager = await loginAs(ctx, 'manager@demo.rakhal.test', 'ManagerPass123');
    worker = await loginAs(ctx, 'worker@demo.rakhal.test', 'WorkerPass123');
    // Clean slate so the opt-in assertion is deterministic.
    await request(server())
      .delete(api('/scoreboard/join'))
      .set(...auth(owner));
  }, 30_000);

  afterAll(async () => {
    await request(server())
      .delete(api('/scoreboard/join'))
      .set(...auth(owner));
    await ctx.app.close();
  });

  it('summary shows the four parts of the farm score', async () => {
    const res = await request(server())
      .get(api('/scoreboard/summary'))
      .set(...auth(owner))
      .expect(200);
    expect(res.body.data.leaderboard_joined).toBe(false);
    expect(res.body.data.parts).toHaveLength(4);
  }, 60_000);

  describe('RBAC', () => {
    it('manager may view the leaderboard', async () => {
      await request(server())
        .get(api('/scoreboard/leaderboard'))
        .set(...auth(manager))
        .expect(200);
    });

    it('manager may NOT join (owner-only)', async () => {
      await request(server())
        .post(api('/scoreboard/join'))
        .set(...auth(manager))
        .send({ accept_data_visibility_terms: true })
        .expect(403);
    });

    it('worker may NOT view (no scoreboard.read)', async () => {
      await request(server())
        .get(api('/scoreboard/summary'))
        .set(...auth(worker))
        .expect(403);
    });

    it('rejects an unauthenticated request', async () => {
      await request(server()).get(api('/scoreboard/leaderboard')).expect(401);
    });
  });
});
