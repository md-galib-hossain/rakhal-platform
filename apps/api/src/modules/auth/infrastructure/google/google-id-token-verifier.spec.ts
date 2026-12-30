import { OAuth2Client } from 'google-auth-library';
import { GoogleIdTokenVerifier } from './google-id-token-verifier';

describe('GoogleIdTokenVerifier', () => {
  const logger = { setContext: jest.fn(), warn: jest.fn() };
  logger.setContext.mockReturnValue(logger);
  const make = (googleClientIds: string[]) =>
    new GoogleIdTokenVerifier({ googleClientIds } as never, logger as never);
  // The library's overloads type the spy's implementation as returning `void`.
  const verifyIdToken = jest.spyOn(
    OAuth2Client.prototype,
    'verifyIdToken',
  ) as unknown as jest.Mock;

  beforeEach(() => {
    verifyIdToken.mockReset();
    logger.warn.mockReset();
  });

  const resolveWith = (payload: object) =>
    verifyIdToken.mockImplementation(() =>
      Promise.resolve({ getPayload: () => payload }),
    );

  it('checks the token against every configured client id', async () => {
    resolveWith({
      sub: 's',
      email: 'a@b.com',
      email_verified: true,
      name: 'A',
      hd: 'b.com',
    });

    await expect(make(['web', 'android']).verify('jwt')).resolves.toEqual({
      sub: 's',
      email: 'a@b.com',
      emailVerified: true,
      name: 'A',
      hostedDomain: 'b.com',
    });
    expect(verifyIdToken).toHaveBeenCalledWith({
      idToken: 'jwt',
      audience: ['web', 'android'],
    });
  });

  it('treats a missing email_verified claim as unverified', async () => {
    resolveWith({ sub: 's', email: 'a@b.com' });

    await expect(make(['web']).verify('jwt')).resolves.toMatchObject({
      emailVerified: false,
    });
  });

  it('never calls the library without an audience', async () => {
    const verifier = make([]);

    expect(verifier.isConfigured()).toBe(false);
    await expect(verifier.verify('jwt')).resolves.toBeNull();
    expect(verifyIdToken).not.toHaveBeenCalled();
  });

  it('returns null and does not log the token when verification fails', async () => {
    verifyIdToken.mockImplementation(() =>
      Promise.reject(new Error('Invalid token signature: secret-jwt')),
    );

    await expect(make(['web']).verify('secret-jwt')).resolves.toBeNull();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('secret-jwt');
  });
});
