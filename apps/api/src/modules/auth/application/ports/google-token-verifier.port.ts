export const GOOGLE_TOKEN_VERIFIER = Symbol('GOOGLE_TOKEN_VERIFIER');

export interface GoogleIdentity {
  /** Google's stable account id. */
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  /** The `hd` claim: set only for Google Workspace accounts. */
  hostedDomain?: string;
}

/** ADR-011: verifies a Google ID token. A port so tests need no real Google credentials. */
export interface GoogleTokenVerifierPort {
  isConfigured(): boolean;
  /** `null` when the token is not a valid Google ID token for one of our client ids. */
  verify(idToken: string): Promise<GoogleIdentity | null>;
}
