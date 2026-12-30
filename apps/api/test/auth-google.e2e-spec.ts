import { createHash, randomUUID } from 'crypto';
import request from 'supertest';
import { authConfig } from '../src/core/config/env';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { PasswordService } from '../src/modules/auth/application/services/password.service';
import {
  GOOGLE_TOKEN_VERIFIER,
  type GoogleIdentity,
} from '../src/modules/auth/application/ports/google-token-verifier.port';
import {
  AuthRepository,
  PasswordChangedError,
} from '../src/modules/auth/infrastructure/persistence/repositories/auth.repository';
import { GoogleIdTokenVerifier } from '../src/modules/auth/infrastructure/google/google-id-token-verifier';
import { createTestApp, TestContext } from './utils/e2e';

/**
 * ADR-011: `POST /auth/google`. The token verifier is faked (no Google credentials exist in tests);
 * everything else is real. Every account here is created by this file and deleted by it.
 */
describe('Auth with Google (e2e)', () => {
  let ctx: TestContext;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const identities = new Map<string, GoogleIdentity>();
  const emails: string[] = [];
  const PASSWORD = 'Password123!';

  const email = (label: string) => {
    const value = `google-${label}-${run}@e2e.rakhal.test`;
    emails.push(value);
    return value;
  };

  /** Returns an id token the fake verifier accepts. */
  function token(address: string, overrides: Partial<GoogleIdentity> = {}) {
    const idToken = `fake-${randomUUID()}`;
    identities.set(idToken, {
      sub: `sub-${address.toLowerCase()}`,
      email: address,
      emailVerified: true,
      name: 'Google Person',
      // A Workspace account: Google is authoritative for the address, so it may be linked.
      hostedDomain: 'e2e.rakhal.test',
      ...overrides,
    });
    return idToken;
  }

  const google = (idToken: string, headers: Record<string, string> = {}) =>
    request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/auth/google`)
      .set(headers)
      .send({ idToken });

  const passwordLogin = (address: string) =>
    request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/auth/login`)
      .set('X-Client', 'mobile')
      .send({ email: address, password: PASSWORD });

  type Data = {
    accessToken: string;
    refreshToken?: string;
    needsFarm: boolean;
    user: { id: string; email: string; isEmailVerified: boolean };
  };
  const data = (res: request.Response) => (res.body as { data: Data }).data;
  const cookies = (res: request.Response) =>
    (res.headers['set-cookie'] ?? []) as unknown as string[];

  async function createUser(
    address: string,
    fields: {
      isEmailVerified?: boolean;
      isBlocked?: boolean;
      deletedAt?: Date;
      lockedUntil?: Date;
    } = {},
  ) {
    const passwordHash = await ctx.app
      .get(PasswordService)
      .hashPassword(PASSWORD);
    return prisma.user.create({
      data: { email: address, name: 'Existing', passwordHash, ...fields },
    });
  }

  beforeAll(async () => {
    ctx = await createTestApp({
      configure: (builder) => {
        builder.overrideProvider(GOOGLE_TOKEN_VERIFIER).useValue({
          isConfigured: () => true,
          verify: (idToken: string) =>
            Promise.resolve(identities.get(idToken) ?? null),
        });
      },
    });
    prisma = ctx.app.get(PrismaService);
  }, 30_000);

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    if (ids.length > 0) {
      const userId = { in: ids };
      await prisma.refreshToken.deleteMany({
        where: { session: { userId } },
      });
      await prisma.session.deleteMany({ where: { userId } });
      await prisma.deviceToken.deleteMany({ where: { userId } });
      await prisma.oAuthAccount.deleteMany({ where: { userId } });
      await prisma.authToken.deleteMany({ where: { userId } });
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await ctx.app.close();
  });

  it('creates a verified, password-less account and signs it in with the refresh cookie', async () => {
    const address = email('new');
    const res = await google(token(address)).expect(201);

    expect(data(res)).toMatchObject({
      needsFarm: true,
      user: { email: address, isEmailVerified: true },
    });
    expect(data(res).refreshToken).toBeUndefined();
    expect(cookies(res).some((c) => c.startsWith('rakhal_refresh='))).toBe(
      true,
    );

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: address },
      include: { oauthAccounts: true, authTokens: true },
    });
    expect(user.passwordHash).toBeNull();
    expect(user.oauthAccounts).toHaveLength(1);
    // No verification mail: nothing issued a verification token.
    expect(user.authTokens).toHaveLength(0);
    await passwordLogin(address).expect(401);
  });

  it('signs the same account in again, even after the Google email changes', async () => {
    const address = email('repeat');
    const first = await google(token(address)).expect(201);
    const second = await google(
      token(email('renamed'), { sub: `sub-${address}` }),
    ).expect(201);

    expect(data(second).user.id).toBe(data(first).user.id);
    expect(
      await prisma.oAuthAccount.count({
        where: { userId: data(first).user.id },
      }),
    ).toBe(1);
  });

  it('gives a native client the refresh token in the body and no cookie', async () => {
    const res = await google(token(email('mobile')), {
      'X-Client': 'mobile',
    }).expect(201);

    expect(data(res).refreshToken).toEqual(expect.any(String));
    expect(cookies(res).some((c) => c.startsWith('rakhal_refresh='))).toBe(
      false,
    );
  });

  it('links a verified account, matching the email in any case, and keeps its password', async () => {
    const address = email('verified');
    const mixed = address.replace('google-', 'Google-');
    emails.push(mixed);
    const user = await createUser(mixed, { isEmailVerified: true });

    const res = await google(token(address)).expect(201);

    expect(data(res).user.id).toBe(user.id);
    await passwordLogin(mixed).expect(201);
  });

  it('prefers the verified account over an unverified one spelled exactly like the token', async () => {
    const address = email('two');
    const mixed = address.replace('google-', 'Google-');
    emails.push(mixed);
    await createUser(address);
    const owner = await createUser(mixed, { isEmailVerified: true });

    const res = await google(token(address)).expect(201);

    expect(data(res).user.id).toBe(owner.id);
  });

  it('linking an unverified account removes its password, sessions and devices', async () => {
    const address = email('unverified');
    const user = await createUser(address);
    const before = data(await passwordLogin(address).expect(201));
    await prisma.deviceToken.create({
      data: { userId: user.id, token: `device-${run}`, platform: 'android' },
    });

    const res = await google(token(address)).expect(201);

    expect(data(res).user).toMatchObject({
      id: user.id,
      isEmailVerified: true,
    });
    await passwordLogin(address).expect(401);
    await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/auth/refresh`)
      .send({ farmId: '', refreshToken: before.refreshToken })
      .expect(401);
    await request(ctx.app.getHttpServer())
      .get(`${ctx.prefix}/auth/me`)
      .set('Authorization', `Bearer ${before.accessToken}`)
      .expect(401);
    expect(await prisma.deviceToken.count({ where: { userId: user.id } })).toBe(
      0,
    );
    // The new Google session works.
    await request(ctx.app.getHttpServer())
      .get(`${ctx.prefix}/auth/me`)
      .set('Authorization', `Bearer ${data(res).accessToken}`)
      .expect(200);
  });

  it.each([true, false])(
    'refuses to link an address Google does not host (verified: %s) and changes nothing',
    async (isEmailVerified) => {
      const address = email(`unhosted-${String(isEmailVerified)}`);
      const user = await createUser(address, { isEmailVerified });

      const res = await google(
        token(address, { hostedDomain: undefined }),
      ).expect(409);

      expect((res.body as { message: string }).message).toContain(
        'Forgot password',
      );
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { oauthAccounts: true },
      });
      expect(after.oauthAccounts).toHaveLength(0);
      expect(after.passwordHash).toBe(user.passwordHash);
    },
  );

  it('still creates a new account for an address Google does not host', async () => {
    await google(
      token(email('new-unhosted'), { hostedDomain: undefined }),
    ).expect(201);
  });

  it('links a gmail.com address without `hd`', async () => {
    const address = `google-gmail-${run}@gmail.com`;
    emails.push(address);
    const user = await createUser(address, { isEmailVerified: true });

    const res = await google(
      token(address, { hostedDomain: undefined }),
    ).expect(201);

    expect(data(res).user.id).toBe(user.id);
  });

  it('refuses a second Google account on an already linked user', async () => {
    const address = email('second-sub');
    const first = data(await google(token(address)).expect(201));

    await google(token(address, { sub: `other-${run}` })).expect(409);

    expect(
      await prisma.oAuthAccount.count({ where: { userId: first.user.id } }),
    ).toBe(1);
  });

  it('a password reset removes the Google link', async () => {
    const address = email('reset');
    const { user } = data(await google(token(address)).expect(201));
    const resetToken = `reset-${randomUUID()}`;
    await prisma.authToken.create({
      data: {
        userId: user.id,
        type: 'PASSWORD_RESET',
        tokenHash: createHash('sha256').update(resetToken).digest('hex'),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/auth/reset-password`)
      .send({ token: resetToken, newPassword: PASSWORD })
      .expect(201);

    expect(
      await prisma.oAuthAccount.count({ where: { userId: user.id } }),
    ).toBe(0);
    await passwordLogin(address).expect(201);
  });

  it('writes no session and no password for a stale hash', async () => {
    const user = await createUser(email('stale'), { isEmailVerified: true });
    const repository = ctx.app.get(AuthRepository);

    await expect(
      repository.completeSuccessfulLogin({
        userId: user.id,
        sessionExpiresAt: new Date(Date.now() + 60_000),
        refreshTokenHash: `hash-${run}`,
        tokenFamily: `family-${run}`,
        refreshTokenExpiresAt: new Date(Date.now() + 60_000),
        expectedPasswordHash: 'no-longer-stored',
      }),
    ).rejects.toBeInstanceOf(PasswordChangedError);
    await expect(
      repository.replacePasswordHash({
        userId: user.id,
        currentHash: 'no-longer-stored',
        nextHash: 'never-written',
      }),
    ).resolves.toBe(false);

    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    const after = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(after.passwordHash).toBe(user.passwordHash);
  });

  it('password login and register treat the email case-insensitively', async () => {
    const address = email('case');
    await google(token(address)).expect(201);
    const mixed = address.replace('google-', 'GOOGLE-');
    emails.push(mixed);

    await request(ctx.app.getHttpServer())
      .post(`${ctx.prefix}/auth/register`)
      .send({ email: mixed, name: 'Twin', password: PASSWORD })
      .expect(409);

    const upper = await createUser(email('Only-Upper'), {
      isEmailVerified: true,
    });
    const res = await passwordLogin(upper.email.toLowerCase()).expect(201);
    expect(data(res).user.id).toBe(upper.id);
  });

  it('does not treat `_` in the email as a wildcard', async () => {
    const other = email('wildXcard');
    await createUser(other, { isEmailVerified: true });
    const address = email('wild_card');

    const res = await google(token(address)).expect(201);

    expect(data(res).user.email).toBe(address.toLowerCase());
  });

  it('matches nothing for a wildcard-only address, and escapes `_` in a real one', async () => {
    const repo = ctx.app.get(AuthRepository);
    const stored = await createUser(email('under_score'), {
      isEmailVerified: true,
    });

    await expect(repo.findUserByEmailForSignIn('%@%')).resolves.toBeNull();
    await expect(repo.isEmailTaken('%@e2e.rakhal.test')).resolves.toBe(false);
    await expect(
      repo.findUserByEmailForSignIn(stored.email.toUpperCase()),
    ).resolves.toMatchObject({ id: stored.id });
  });

  it.each([
    ['blocked', { isBlocked: true }],
    ['deleted', { deletedAt: new Date() }],
    ['locked', { lockedUntil: new Date(Date.now() + 3_600_000) }],
  ])(
    'rejects a %s account with the generic 401 and changes nothing',
    async (label, fields) => {
      const address = email(label);
      const user = await createUser(address, fields);

      const res = await google(token(address), {
        'Accept-Language': 'en',
      }).expect(401);

      expect((res.body as { message: string }).message).toBe(
        'Invalid credentials',
      );
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { oauthAccounts: true },
      });
      expect(after.passwordHash).toBe(user.passwordHash);
      expect(after.oauthAccounts).toHaveLength(0);
    },
  );

  it('rejects a bad token and an unverified Google email', async () => {
    await google('not-a-token').expect(401);
    const address = email('not-verified');
    await google(token(address, { emailVerified: false })).expect(401);
    expect(await prisma.user.count({ where: { email: address } })).toBe(0);
  });

  it('validates the body', async () => {
    await google('').expect(400);
  });

  it('answers clearly when no client id is configured', async () => {
    const unconfigured = await createTestApp({
      configure: (builder) => {
        builder.overrideProvider(GOOGLE_TOKEN_VERIFIER).useFactory({
          factory: () =>
            new GoogleIdTokenVerifier(
              { ...authConfig(), googleClientIds: [] },
              undefined as never,
            ),
        });
      },
    });
    try {
      const res = await request(unconfigured.app.getHttpServer())
        .post(`${unconfigured.prefix}/auth/google`)
        .send({ idToken: 'anything' })
        .expect(404);
      expect((res.body as { message: string }).message).toBe(
        'Google sign-in is not configured',
      );
    } finally {
      await unconfigured.app.close();
    }
  }, 30_000);
});
