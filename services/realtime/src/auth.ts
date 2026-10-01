/**
 * Handshake authentication for the realtime gateway — Stage 6.
 *
 * The gateway must never trust a token it has not verified. The scaffold this
 * replaces accepted any string longer than eight characters and sliced a user id
 * out of it, which is not authentication: it is a socket that opens for anyone
 * who can type. Every connection here is verified against the backend's public
 * signing key before the hub sees it.
 *
 * ## Why asymmetric, and why the JWKS
 *
 * The backend mints RS256 access tokens (`JwtConfiguration`) and publishes the
 * public half at `/.well-known/jwks.json` (`JwksController`). The gateway holds
 * only public material, so a compromised gateway cannot mint a session — the
 * whole reason the tokens are asymmetric. `createRemoteJWKSet` caches and
 * rotates keys, so a key rotation on the backend does not require a restart
 * here.
 *
 * Three checks, each load-bearing: the **signature** proves the backend issued
 * it, the **issuer** places it, and the **audience** keeps a token minted for
 * one consumer from being accepted by another. Dropping the audience check, in
 * particular, is how an MFA step-up token — signed with the same key but a
 * different audience — becomes a full session.
 *
 * ## Failing closed
 *
 * No configured key source means no connections, not "accept everything". The
 * factory returns a verifier that refuses every token when unconfigured, and
 * `server.ts` closes the socket with 4401. A gateway that silently degrades to
 * no verification is worse than one that is down.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface RealtimeIdentity {
  /** The authenticated subject — the user id the hub routes on. */
  userId: string;
  /** Roles from the `roles` claim, for future conversation-scoped checks. */
  roles: string[];
}

export interface VerifierConfig {
  /** Where verification keys come from. Remote in production; local in tests. */
  keySource: JWTVerifyGetKey | null;
  issuer: string;
  audience: string;
}

/** Anything the verifier returns is a fully-validated identity. */
export class TokenVerifier {
  constructor(private readonly config: VerifierConfig) {}

  /**
   * Verifies a bearer token. Returns the identity, or `null` for anything that
   * fails — expired, wrong issuer, wrong audience, bad signature, no subject.
   * The reason is deliberately not distinguished to the caller: a token oracle
   * that says *why* it failed is a token oracle.
   */
  async verify(token: string | undefined): Promise<RealtimeIdentity | null> {
    if (!token || token.length === 0) return null;
    const keySource = this.config.keySource;
    if (keySource === null) return null;

    try {
      const { payload } = await jwtVerify(token, keySource, {
        issuer: this.config.issuer,
        audience: this.config.audience,
        algorithms: ['RS256'],
      });
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;

      const roles = Array.isArray(payload['roles'])
        ? payload['roles'].filter((role): role is string => typeof role === 'string')
        : [];
      return { userId: payload.sub, roles };
    } catch {
      return null;
    }
  }
}

export interface RealtimeEnv {
  /** Backend base URL, e.g. `http://localhost:8080`. Blank disables verification. */
  backendBaseUrl?: string;
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
}

/**
 * Builds the verifier from configuration.
 *
 * `jwksUrl` wins when set (a test or a deployment pointing at a CDN); otherwise
 * it is derived from `backendBaseUrl`. When neither is present the key source is
 * `null` and every connection is refused — see the fencing note in the module
 * comment.
 */
export function verifierFromEnv(env: RealtimeEnv = process.env): TokenVerifier {
  const jwksUrl =
    env.jwksUrl && env.jwksUrl.trim().length > 0
      ? env.jwksUrl.trim()
      : env.backendBaseUrl && env.backendBaseUrl.trim().length > 0
        ? `${env.backendBaseUrl.trim().replace(/\/+$/, '')}/.well-known/jwks.json`
        : null;

  return new TokenVerifier({
    keySource: jwksUrl === null ? null : createRemoteJWKSet(new URL(jwksUrl)),
    issuer: env.issuer ?? 'https://api.popelry.com',
    audience: env.audience ?? 'popelry-api',
  });
}

/** Extracts the token from `?token=` on the handshake URL, or null. */
export function tokenFromUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url, 'http://localhost');
    return parsed.searchParams.get('token') ?? undefined;
  } catch {
    return undefined;
  }
}
