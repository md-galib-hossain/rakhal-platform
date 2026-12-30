import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  isEmailIdentifier,
  normalizeUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  usernameProblem,
} from '../../domain/username';
import type { ConfigType } from '@nestjs/config';
import {
  AuditAction,
  AuthProvider,
  Language,
  SessionStatus,
  type User,
} from '@prisma/client';
import { AppLanguage } from 'src/common/i18n/language';
import { createHash, randomBytes } from 'crypto';
import { DomainEventBusService } from 'src/common/events/domain-event-bus.service';
import { authConfig } from 'src/core/config/env';
import { CacheService } from 'src/core/cache/cache.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import { USER_REGISTERED_EVENT } from 'src/modules/auth/domain/events/user-registered.event';
import {
  ChangePasswordInput,
  ForgotPasswordInput,
  GoogleLoginInput,
  LoginInput,
  LogoutInput,
  RefreshTokenInput,
  RegisterInput,
  ResetPasswordInput,
  RevokeSessionInput,
} from '../dto/auth.inputs';
import { LoginContext } from '../../domain/login-context.type';
import { LoginFarmSummary, LoginResult } from '../../domain/login-result.type';
import { RegisterResult } from '../../domain/register-result.type';
import { RegisteredUser } from '../../domain/registered-user.type';
import { AuthTokenPayload } from '../../domain/auth-token-payload.type';
import {
  AuthRepository,
  OAuthLinkConflictError,
  PasswordChangedError,
  RefreshTokenAlreadyRotatedError,
} from '../../infrastructure/persistence/repositories/auth.repository';
import { PermissionService } from 'src/modules/permission/application/services/permission.service';
import {
  GOOGLE_TOKEN_VERIFIER,
  type GoogleIdentity,
  type GoogleTokenVerifierPort,
} from '../ports/google-token-verifier.port';
import { PasswordService } from './password.service';
import { PermissionsVersionCacheService } from './permissions-version-cache.service';
import { RefreshTokenService } from './refresh-token.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';
import { PASSWORD_CHANGED_EVENT } from 'src/modules/auth/domain/events/password-changed.event';
import { PASSWORD_RESET_REQUESTED_EVENT } from 'src/modules/auth/domain/events/password-reset-requested.event';
import { PASSWORD_RESET_SUCCESSFUL_EVENT } from 'src/modules/auth/domain/events/password-reset-successful.event';

@Injectable()
export class AuthService {
  private readonly log: LoggerService;
  private readonly passwordResetTokenTtlMinutes = 30;
  /** Grace window a rotated refresh token's result stays replayable for a
   * near-simultaneous duplicate request (see `refresh()`). */
  private readonly refreshRotationGraceSeconds = 10;

  constructor(
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>,
    private readonly authRepository: AuthRepository,
    private readonly passwordService: PasswordService,
    private readonly sessionService: SessionService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly permissionsVersionCache: PermissionsVersionCacheService,
    private readonly permissionService: PermissionService,
    private readonly tokenService: TokenService,
    private readonly eventBus: DomainEventBusService,
    private readonly logger: LoggerService,
    private readonly cacheService: CacheService,
    @Inject(GOOGLE_TOKEN_VERIFIER)
    private readonly googleTokenVerifier: GoogleTokenVerifierPort,
  ) {
    this.log = this.logger.setContext(AuthService.name);
  }

  async register(dto: RegisterInput): Promise<RegisterResult> {
    // The unique index is case-sensitive; an account may exist under another spelling.
    if (await this.authRepository.isEmailTaken(dto.email)) {
      throw new ConflictException('Email already exists');
    }
    const passwordHash = await this.passwordService.hashPassword(dto.password);

    try {
      const user = await this.authRepository.createUser({
        email: dto.email,
        name: dto.name,
        passwordHash,
      });
      this.eventBus.emit(USER_REGISTERED_EVENT, {
        userId: user.id,
        email: user.email,
        name: user.name,
        tenantId: user.id,
        farmId: null,
      });

      this.log.audit('auth.register', {
        userId: user.id,
        tenantId: user.id,
        farmId: null,
        correlationId: null,
        timestamp: new Date().toISOString(),
        emailDomain: dto.email.split('@')[1] ?? null,
      });

      return {
        user: this.toRegisteredUser(user),
      };
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('Email already exists');
      }

      throw error;
    }
  }

  async login(dto: LoginInput): Promise<LoginResult> {
    return this.loginWithContext(dto);
  }

  async refresh(dto: RefreshTokenInput, rawRefreshToken?: string) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const incomingTokenHash =
      this.refreshTokenService.hashToken(rawRefreshToken);

    const storedToken =
      await this.refreshTokenService.findByRawToken(rawRefreshToken);

    if (!storedToken?.session?.user) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const now = new Date();
    const session = storedToken.session;
    const user = session.user;

    // Farm-switch guard: `dto.farmId` used to be trusted verbatim, letting any
    // authenticated caller mint a token scoped to a farm they don't belong to.
    // `''` (needsFarm placeholder) and `'bootstrap'` (pre-first-farm onboarding
    // sentinel) are not real farm ids, so they skip this check.
    if (dto.farmId && dto.farmId !== 'bootstrap') {
      const isMember = await this.authRepository.isActiveFarmMember(
        user.id,
        dto.farmId,
      );
      if (!isMember) {
        throw new UnauthorizedException('Not a member of this farm');
      }
    }

    if (
      storedToken.isRevoked ||
      storedToken.expiresAt.getTime() <= now.getTime() ||
      session.status !== SessionStatus.ACTIVE ||
      session.expiresAt.getTime() <= now.getTime()
    ) {
      return this.replayRotationOrMarkReuse({
        incomingTokenHash,
        storedTokenId: storedToken.id,
        tokenFamily: storedToken.tokenFamily,
        session,
        user,
        farmId: dto.farmId,
      });
    }

    const nextRefreshToken = this.refreshTokenService.generateToken();
    const nextRefreshTokenHash =
      this.refreshTokenService.hashToken(nextRefreshToken);
    const nextRefreshTokenExpiresAt = new Date(
      now.getTime() + this.parseDurationToMs(this.config.refreshExpiresIn),
    );

    let rotationResult: Awaited<
      ReturnType<RefreshTokenService['completeRotation']>
    >;
    try {
      rotationResult = await this.refreshTokenService.completeRotation({
        refreshTokenId: storedToken.id,
        tokenFamily: storedToken.tokenFamily,
        tokenHash: nextRefreshTokenHash,
        tokenExpiresAt: nextRefreshTokenExpiresAt,
        parentTokenId: storedToken.id,
        sessionId: session.id,
        userId: user.id,
        farmId: dto.farmId,
        deviceName: session.deviceName ?? undefined,
      });
    } catch (error) {
      if (error instanceof RefreshTokenAlreadyRotatedError) {
        // Lost the atomic claim to a near-simultaneous duplicate call (two
        // tabs, or the proactive middleware + reactive 401-retry both
        // firing on the same stale cookie). The winner is finishing its own
        // transaction right now — give it a moment to publish its replay
        // entry before treating this as real reuse.
        return this.replayRotationOrMarkReuse({
          incomingTokenHash,
          storedTokenId: storedToken.id,
          tokenFamily: storedToken.tokenFamily,
          session,
          user,
          farmId: dto.farmId,
          retries: 3,
        });
      }
      throw error;
    }

    const accessToken = await this.tokenService.signAccessToken(
      this.buildAccessTokenPayload({
        userId: user.id,
        sessionId: rotationResult.session.id,
        farmId: dto.farmId,
        permissionsVersion: user.permissionsVersion,
      }),
    );

    await this.permissionsVersionCache.set(user.id, user.permissionsVersion);

    this.log.audit('auth.refresh', {
      userId: user.id,
      sessionId: rotationResult.session.id,
      tokenFamily: storedToken.tokenFamily,
      farmId: dto.farmId,
    });

    const result: LoginResult = {
      accessToken,
      refreshToken: nextRefreshToken,
      sessionId: rotationResult.session.id,
      user: this.toRegisteredUser(user),
      farmId: dto.farmId,
      needsFarm: dto.farmId === '',
    };

    await this.cacheService.set(
      this.rotationCacheKey(incomingTokenHash),
      result,
      this.refreshRotationGraceSeconds,
    );

    return result;
  }

  private rotationCacheKey(tokenHash: string): string {
    return `auth:refresh-rotated:${tokenHash}`;
  }

  /** Shared by both the pre-check "already revoked/expired" branch and the
   * "lost the atomic rotation claim" catch in `refresh()`. A near-simultaneous
   * duplicate refresh call (two tabs, or the proactive middleware + reactive
   * 401-retry both firing on the same stale cookie) can present a token a
   * beat after another request already rotated it. Rather than treat that as
   * an attack, replay the just-completed rotation's result within a short
   * grace window — real reuse (replayed after this cache entry expires, or
   * of a token that was never actually "current") still falls through to
   * revoking the whole family below. */
  private async replayRotationOrMarkReuse(params: {
    incomingTokenHash: string;
    storedTokenId: string;
    tokenFamily: string;
    session: { id: string; deviceName: string | null };
    user: { id: string };
    farmId: string;
    retries?: number;
  }): Promise<LoginResult> {
    const {
      incomingTokenHash,
      storedTokenId,
      tokenFamily,
      session,
      user,
      farmId,
    } = params;
    const retries = params.retries ?? 0;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const replay = await this.cacheService.get<LoginResult>(
        this.rotationCacheKey(incomingTokenHash),
      );
      if (replay) {
        return replay;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 75));
      }
    }

    await this.refreshTokenService.markReuse({
      refreshTokenId: storedTokenId,
      tokenFamily,
      sessionId: session.id,
      userId: user.id,
      ipAddress: undefined,
      userAgent: undefined,
      deviceName: session.deviceName ?? undefined,
      farmId,
    });

    this.log.warn('Refresh token reuse detected', {
      userId: user.id,
      sessionId: session.id,
      tokenFamily,
      farmId,
    });

    throw new UnauthorizedException('Invalid refresh token');
  }

  async logoutCurrentSession(userId: string, sessionId: string) {
    const result = await this.sessionService.revokeSessionForUser(
      sessionId,
      userId,
      AuditAction.LOGOUT,
    );

    if (!result) {
      throw new UnauthorizedException('Session not found');
    }

    await this.permissionsVersionCache.invalidate(userId);

    this.log.audit('auth.logout', {
      userId,
      sessionId,
    });

    return {
      success: true,
    };
  }

  async logoutAllSessions(userId: string) {
    const result = await this.sessionService.revokeAllSessionsForUser(userId);

    await this.permissionsVersionCache.invalidate(userId);

    this.log.audit('auth.logout_all', {
      userId,
      revokedSessions: result.revokedSessions,
      revokedRefreshTokens: result.revokedRefreshTokens,
    });

    return {
      success: true,
      ...result,
    };
  }

  async listSessions(userId: string) {
    return this.sessionService.listUserSessions(userId);
  }

  async revokeSessionForCurrentUser(userId: string, sessionId: string) {
    const result = await this.sessionService.revokeSessionForUser(
      sessionId,
      userId,
      AuditAction.SESSION_REVOKED,
    );

    if (!result) {
      throw new UnauthorizedException('Session not found');
    }

    await this.permissionsVersionCache.invalidate(userId);

    this.log.audit('auth.session_revoked', {
      userId,
      sessionId,
      revokedRefreshTokens: result.revokedRefreshTokens,
    });

    return {
      success: true,
      ...result,
    };
  }

  logout(dto: LogoutInput) {
    void dto;
    return {
      success: true,
    };
  }

  logoutAll(userId: string) {
    return this.logoutAllSessions(userId);
  }

  sessions(userId: string) {
    return this.listSessions(userId);
  }

  revokeSession(dto: RevokeSessionInput) {
    void dto;
    return {
      success: true,
    };
  }

  /** Never returns `passwordHash` (RAKHAL-259 — it used to leak via `findUserById`).
   * `permissions` (RAKHAL-260) is best-effort: a `bootstrap`-scoped token or a user with no
   * membership on the token's farm has nothing to resolve, so it degrades to `[]` rather than
   * failing the whole request. */
  async me(userId: string, farmId: string, permissionsVersion: number) {
    const user = await this.authRepository.findSafeUserById(userId);
    const permissions = await this.resolvePermissionsSafely(
      userId,
      farmId,
      permissionsVersion,
    );

    return { ...user, permissions };
  }

  private async resolvePermissionsSafely(
    userId: string,
    farmId: string,
    permissionsVersion: number,
  ): Promise<string[]> {
    try {
      return await this.permissionService.resolvePermissions(
        userId,
        farmId,
        permissionsVersion,
      );
    } catch {
      return [];
    }
  }

  /**
   * WP5b: set or change the caller's own login username. Normalised to lowercase; length, format and
   * reserved words are rejected with 400; a name taken by anyone else is 409. Idempotent for the same name.
   */
  async updateUsername(userId: string, rawUsername: string) {
    const username = normalizeUsername(rawUsername);
    const problem = usernameProblem(username);
    if (problem) {
      throw new BadRequestException(
        problem === 'length'
          ? `Username must be ${USERNAME_MIN_LENGTH}-${USERNAME_MAX_LENGTH} characters`
          : problem === 'reserved'
            ? 'This username is reserved'
            : 'Username may only contain letters, digits, dot, underscore and hyphen, and must start and end with a letter or digit',
      );
    }

    const holder = await this.authRepository.findUserByUsername(username);
    if (holder && holder.id !== userId) {
      throw new ConflictException('Username is already taken');
    }

    try {
      const updated = await this.authRepository.updateUsername(
        userId,
        username,
      );
      this.log.audit('auth.username_changed', { userId });
      return updated;
    } catch (error) {
      // Lost a race to another user claiming the same name between the check and the write.
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException('Username is already taken');
      }
      throw error;
    }
  }

  private dummyHash?: Promise<string>;

  private async verifyAgainstDummyHash(password: string): Promise<void> {
    this.dummyHash ??= this.passwordService.hashPassword(
      'rakhal-timing-equaliser',
    );
    try {
      await this.passwordService.verifyPassword(await this.dummyHash, password);
    } catch {
      // The result is irrelevant; only the elapsed time matters.
    }
  }

  /** Language toggle persists to the user's profile (RAKHAL-107). */
  updateLanguage(userId: string, preferredLanguage: AppLanguage) {
    return this.authRepository.updatePreferredLanguage(
      userId,
      preferredLanguage.toUpperCase() as Language,
    );
  }

  async verifyEmailToken(token: string) {
    const user = await this.authRepository.verifyEmailToken(token);
    if (!user) {
      this.log.warn('Email verification failed for invalid token', {
        emailId: null,
        userId: null,
        tenantId: null,
        farmId: null,
        correlationId: null,
        timestamp: new Date().toISOString(),
      });
      throw new UnauthorizedException('Invalid verification token');
    }

    this.log.audit('auth.email_verified', {
      emailId: null,
      userId: user.id,
      tenantId: user.id,
      farmId: null,
      correlationId: null,
      timestamp: new Date().toISOString(),
      emailDomain: user.email.split('@')[1] ?? null,
    });

    return { success: true };
  }

  async forgotPassword(email: string): Promise<{ success: true }> {
    const input: ForgotPasswordInput = { email };
    const user = await this.authRepository.findUserByEmailForSignIn(
      input.email,
    );

    if (user) {
      const resetToken = randomBytes(48).toString('hex');
      const tokenHash = this.hashToken(resetToken);
      const expiresAt = new Date(
        Date.now() + this.passwordResetTokenTtlMinutes * 60 * 1000,
      );

      await this.authRepository.createResetToken({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      this.eventBus.emit(PASSWORD_RESET_REQUESTED_EVENT, {
        userId: user.id,
        email: user.email,
        name: user.name,
        token: resetToken,
        tenantId: user.id,
        farmId: null,
      });

      this.log.audit('auth.password_reset_requested', {
        userId: user.id,
        tenantId: user.id,
        farmId: null,
        correlationId: null,
        timestamp: new Date().toISOString(),
      });
    }

    return { success: true };
  }

  async resetPassword(input: ResetPasswordInput): Promise<{ success: true }> {
    const tokenHash = this.hashToken(input.token);
    const resetToken = await this.authRepository.findResetToken(tokenHash);

    if (!resetToken?.user) {
      throw new UnauthorizedException('Invalid reset token');
    }

    const nextPasswordHash = await this.passwordService.hashPassword(
      input.newPassword,
    );

    await this.authRepository.resetUserPassword(
      resetToken.user.id,
      nextPasswordHash,
    );
    await this.authRepository.markResetTokenUsed(resetToken.id);
    await this.revokeAccessAfterPasswordUpdate(resetToken.user.id);

    this.eventBus.emit(PASSWORD_RESET_SUCCESSFUL_EVENT, {
      userId: resetToken.user.id,
      tenantId: resetToken.user.id,
      farmId: null,
    });

    this.log.audit('auth.password_reset_successful', {
      userId: resetToken.user.id,
      tenantId: resetToken.user.id,
      farmId: null,
      correlationId: null,
      timestamp: new Date().toISOString(),
    });

    return { success: true };
  }

  async changePassword(
    userId: string,
    input: ChangePasswordInput,
  ): Promise<{ success: true }> {
    const user = await this.authRepository.findUserById(userId);

    if (!user?.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isCurrentPasswordValid = await this.passwordService.verifyPassword(
      user.passwordHash,
      input.currentPassword,
    );

    if (!isCurrentPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const nextPasswordHash = await this.passwordService.hashPassword(
      input.newPassword,
    );

    const replaced = await this.authRepository.replacePasswordHash({
      userId: user.id,
      currentHash: user.passwordHash,
      nextHash: nextPasswordHash,
    });
    if (!replaced) {
      throw new UnauthorizedException('Invalid credentials');
    }
    await this.revokeAccessAfterPasswordUpdate(user.id);

    this.eventBus.emit(PASSWORD_CHANGED_EVENT, {
      userId: user.id,
      tenantId: user.id,
      farmId: null,
    });

    this.log.audit('auth.password_changed', {
      userId: user.id,
      tenantId: user.id,
      farmId: null,
      correlationId: null,
      timestamp: new Date().toISOString(),
    });

    return { success: true };
  }

  async loginWithContext(
    dto: LoginInput,
    context: LoginContext = {},
  ): Promise<LoginResult> {
    // WP5b: `email` (legacy) or `identifier` (email or username). An identifier is an email exactly when
    // it contains `@`; usernames can never contain one.
    const identifier = dto.email ?? dto.identifier ?? '';
    const user = isEmailIdentifier(identifier)
      ? await this.authRepository.findUserByEmailForSignIn(identifier)
      : await this.authRepository.findUserByUsername(
          normalizeUsername(identifier),
        );

    if (!user?.passwordHash || user.deletedAt) {
      // Spend the same argon2 time as a real check so "unknown identifier" is not distinguishable by timing.
      await this.verifyAgainstDummyHash(dto.password);
      this.log.warn('Rejected login for invalid credentials', {
        identifierKind: isEmailIdentifier(identifier) ? 'email' : 'username',
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.assertNotBlockedOrLocked(user, context);

    const isValid = await this.passwordService.verifyPassword(
      user.passwordHash,
      dto.password,
    );

    if (!isValid) {
      // RD-043: age the streak over the configured window instead of accumulating forever — a
      // failure older than `windowSeconds` starts a fresh streak (1) rather than incrementing.
      const windowExpired =
        !!user.lastFailedLoginAt &&
        Date.now() - user.lastFailedLoginAt.getTime() >
          this.config.lockout.windowSeconds * 1000;
      const nextFailedAttempts = windowExpired
        ? 1
        : user.failedLoginAttempts + 1;
      await this.handleFailedLogin(user.id, nextFailedAttempts, context);
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.issueSession(user, dto.farmId, context, user.passwordHash);
  }

  /**
   * ADR-011: sign in (or create the account) with a Google ID token. Lookup order: the linked Google
   * account, then the email, then a new user. Deleted, blocked and locked accounts get the same generic
   * 401 as password login, before anything about them is changed.
   */
  async loginWithGoogle(
    dto: GoogleLoginInput,
    context: LoginContext = {},
  ): Promise<LoginResult> {
    if (!this.googleTokenVerifier.isConfigured()) {
      // 404, not 503: the exception filter hides 5xx messages in production.
      throw new NotFoundException('Google sign-in is not configured');
    }

    const identity = await this.googleTokenVerifier.verify(dto.idToken);
    if (!identity?.emailVerified) {
      this.log.warn('Rejected Google sign-in', {
        reason: identity ? 'email-not-verified' : 'invalid-token',
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    let user: User;
    try {
      user = await this.resolveGoogleUser(identity, context);
    } catch (error) {
      // A concurrent sign-in created the user or the link first: resolve again against what it wrote.
      if (!this.isUniqueConstraintError(error)) throw error;
      user = await this.resolveGoogleUser(identity, context);
    }

    return this.issueSession(user, dto.farmId, context);
  }

  private async resolveGoogleUser(
    identity: GoogleIdentity,
    context: LoginContext,
  ): Promise<User> {
    const linked = await this.authRepository.findUserByOAuthAccount(
      AuthProvider.GOOGLE,
      identity.sub,
    );
    if (linked) {
      await this.assertCanSignIn(linked, context);
      return linked;
    }

    const existing = await this.authRepository.findUserByEmailIgnoringCase(
      identity.email,
    );
    if (existing) {
      await this.assertCanSignIn(existing, context);
      // Google vouches for who holds an address now only for its own domains and Workspace ones.
      if (!this.isGoogleAuthoritative(identity)) {
        throw this.googleLinkRefused(existing.id, 'email-not-google-hosted');
      }
      let linkResult: { user: User; passwordRemoved: boolean };
      try {
        linkResult = await this.authRepository.linkOAuthAccount({
          userId: existing.id,
          provider: AuthProvider.GOOGLE,
          providerAccountId: identity.sub,
        });
      } catch (error) {
        if (error instanceof OAuthLinkConflictError) {
          throw this.googleLinkRefused(existing.id, 'other-google-account');
        }
        throw error;
      }
      const { user, passwordRemoved } = linkResult;
      if (passwordRemoved) {
        await this.permissionsVersionCache.invalidate(user.id);
      }
      this.log.audit('auth.google_linked', {
        userId: user.id,
        passwordRemoved,
      });
      return user;
    }

    const email = identity.email.toLowerCase();
    // No USER_REGISTERED event: its only listener mails a verification link, and Google already
    // verified this address.
    const user = await this.authRepository.createOAuthUser({
      email,
      name: identity.name?.trim() || email.split('@')[0],
      provider: AuthProvider.GOOGLE,
      providerAccountId: identity.sub,
    });
    this.log.audit('auth.register', {
      userId: user.id,
      tenantId: user.id,
      farmId: null,
      correlationId: null,
      timestamp: new Date().toISOString(),
      emailDomain: email.split('@')[1] ?? null,
      provider: AuthProvider.GOOGLE,
    });
    return user;
  }

  private isGoogleAuthoritative(identity: GoogleIdentity): boolean {
    return (
      Boolean(identity.hostedDomain) ||
      /@(gmail|googlemail)\.com$/i.test(identity.email)
    );
  }

  /** 409 is what tells the web app to show its own translated version of this. */
  private googleLinkRefused(userId: string, reason: string) {
    this.log.warn('Refused to link a Google account', { userId, reason });
    return new ConflictException(
      'This email already has an account. Sign in with your password, or use "Forgot password".',
    );
  }

  private async assertCanSignIn(
    user: User,
    context: LoginContext,
  ): Promise<void> {
    if (user.deletedAt) {
      throw new UnauthorizedException('Invalid credentials');
    }
    await this.assertNotBlockedOrLocked(user, context);
  }

  private async assertNotBlockedOrLocked(
    user: User,
    context: LoginContext,
  ): Promise<void> {
    if (!user.isBlocked && !this.isLockActive(user.lockedUntil)) return;

    const reason = user.isBlocked ? 'blocked-user' : 'account-locked';
    await this.authRepository.recordSuspiciousLogin({
      userId: user.id,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      deviceName: context.deviceName,
      reason,
    });
    this.log.warn('Rejected login for blocked or locked account', {
      userId: user.id,
      reason,
    });
    throw new UnauthorizedException('Invalid credentials');
  }

  /** Everything after the caller's identity is proven: shared by password and Google sign-in. */
  private async issueSession(
    user: User,
    requestedFarmId: string | undefined,
    context: LoginContext,
    expectedPasswordHash?: string,
  ): Promise<LoginResult> {
    // Resolve the token's farmId. Explicit `dto.farmId` is passed through
    // verbatim (unchanged behavior — includes the historical `"bootstrap"`
    // placeholder some callers still send). Omitted → auto-resolve from the
    // caller's real memberships: 0 → `""` + `needsFarm`, 1 → auto-scoped,
    // 2+ → `""` + the farm list, so the client can `POST /auth/refresh
    // {farmId}` to escalate without a second password-bearing login.
    let farmId = requestedFarmId;
    let farms: LoginFarmSummary[] | undefined;
    if (farmId === undefined) {
      const memberships = await this.authRepository.listActiveFarmMemberships(
        user.id,
      );
      if (memberships.length === 1) {
        farmId = memberships[0].id;
      } else {
        farmId = '';
        if (memberships.length > 1) {
          farms = memberships;
        }
      }
    }

    const refreshToken = this.refreshTokenService.generateToken();
    const sessionExpiresAt = this.parseExpiresInToDate(
      this.config.refreshExpiresIn,
    );
    const refreshTokenExpiresAt = sessionExpiresAt;
    const tokenFamily = randomBytes(16).toString('hex');
    const refreshTokenHash = this.refreshTokenService.hashToken(refreshToken);

    let session: { id: string };
    try {
      ({ session } = await this.authRepository.completeSuccessfulLogin({
        userId: user.id,
        sessionExpiresAt,
        refreshTokenHash,
        tokenFamily,
        refreshTokenExpiresAt,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        deviceName: context.deviceName,
        expectedPasswordHash,
      }));
    } catch (error) {
      if (error instanceof PasswordChangedError) {
        throw new UnauthorizedException('Invalid credentials');
      }
      throw error;
    }

    const accessToken = await this.tokenService.signAccessToken(
      this.buildAccessTokenPayload({
        userId: user.id,
        sessionId: session.id,
        farmId,
        permissionsVersion: user.permissionsVersion,
      }),
    );

    await this.permissionsVersionCache.set(user.id, user.permissionsVersion);

    this.log.audit('auth.login', {
      userId: user.id,
      sessionId: session.id,
      farmId,
      deviceName: context.deviceName ?? null,
    });

    return {
      accessToken,
      refreshToken,
      sessionId: session.id,
      user: this.toRegisteredUser(user),
      farmId,
      needsFarm: farmId === '',
      farms,
    };
  }

  private async handleFailedLogin(
    userId: string,
    failedLoginAttempts: number,
    context: LoginContext,
  ): Promise<void> {
    const lockedUntil =
      failedLoginAttempts >= this.config.lockout.maxFailedAttempts
        ? new Date(Date.now() + this.config.lockout.durationSeconds * 1000)
        : null;

    await this.authRepository.recordFailedLoginAttempt({
      userId,
      failedLoginAttempts: lockedUntil !== null ? 0 : failedLoginAttempts,
      lockedUntil,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      deviceName: context.deviceName,
      reason: 'invalid-password',
    });

    this.log.warn('Rejected login for invalid password', {
      userId,
      failedLoginAttempts,
      lockedUntil: lockedUntil?.toISOString() ?? null,
    });
  }

  private buildAccessTokenPayload(data: {
    userId: string;
    sessionId: string;
    farmId: string;
    permissionsVersion: number;
  }): AuthTokenPayload {
    return {
      sub: data.userId,
      sessionId: data.sessionId,
      farmId: data.farmId,
      permissionsVersion: data.permissionsVersion,
    };
  }

  private isLockActive(lockedUntil: Date | null) {
    return Boolean(lockedUntil && lockedUntil.getTime() > Date.now());
  }

  private parseExpiresInToDate(expiresIn: string): Date {
    const durationMs = this.parseDurationToMs(expiresIn);
    return new Date(Date.now() + durationMs);
  }

  private parseDurationToMs(value: string): number {
    const match = /^(?<amount>\d+)(?<unit>ms|s|m|h|d)$/i.exec(value.trim());

    if (!match?.groups) {
      return 30 * 24 * 60 * 60 * 1000;
    }

    const amount = Number(match.groups.amount);
    const unit = match.groups.unit.toLowerCase();
    const multipliers: Record<string, number> = {
      ms: 1,
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };

    return amount * multipliers[unit];
  }

  private toRegisteredUser(user: {
    id: string;
    email: string;
    name: string;
    isEmailVerified?: boolean;
  }): RegisteredUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      isEmailVerified: user.isEmailVerified ?? false,
    };
  }

  private hashToken(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === 'P2002',
    );
  }

  private async revokeAccessAfterPasswordUpdate(userId: string): Promise<void> {
    await this.sessionService.revokeAllSessionsForUser(userId);
    await this.permissionsVersionCache.invalidate(userId);
    await this.permissionService.invalidateForUser(userId);
  }
}
