import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import { authConfig } from 'src/core/config/env';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import type {
  GoogleIdentity,
  GoogleTokenVerifierPort,
} from '../../application/ports/google-token-verifier.port';

@Injectable()
export class GoogleIdTokenVerifier implements GoogleTokenVerifierPort {
  private readonly client = new OAuth2Client();

  constructor(
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>,
    private readonly logger: LoggerService,
  ) {}

  isConfigured(): boolean {
    return this.config.googleClientIds.length > 0;
  }

  async verify(idToken: string): Promise<GoogleIdentity | null> {
    // An empty audience list would skip the audience check in the library.
    if (!this.isConfigured()) return null;

    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.config.googleClientIds,
      });
      const payload = ticket.getPayload();
      if (!payload?.sub || !payload.email) return null;

      return {
        sub: payload.sub,
        email: payload.email,
        emailVerified: payload.email_verified === true,
        name: payload.name,
        hostedDomain: payload.hd,
      };
    } catch (error) {
      // Name only: the library's messages can contain the token itself.
      this.logger
        .setContext(GoogleIdTokenVerifier.name)
        .warn('Google ID token verification failed', {
          errorName: error instanceof Error ? error.name : 'unknown',
        });
      return null;
    }
  }
}
