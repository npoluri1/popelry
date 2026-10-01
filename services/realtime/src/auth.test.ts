import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';

import { TokenVerifier, tokenFromUrl, verifierFromEnv } from './auth.ts';

const ISSUER = 'https://api.popelry.com';
const AUDIENCE = 'popelry-api';

interface TestKeys {
  /** An RS256 key source that will verify the tokens minted below. */
  verifier: TokenVerifier;
  sign: (options: {
    subject?: string;
    issuer?: string;
    audience?: string;
    expiresIn?: string;
    algorithm?: string;
    roles?: string[];
  }) => Promise<string>;
}

async function buildKeys(): Promise<TestKeys> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'test-kid', use: 'sig', alg: 'RS256' };
  const keySource = createLocalJWKSet({ keys: [jwk] });

  return {
    verifier: new TokenVerifier({ keySource, issuer: ISSUER, audience: AUDIENCE }),
    sign: async (options) => {
      const jwt = new SignJWT(options.roles ? { roles: options.roles } : {})
        .setProtectedHeader({ alg: options.algorithm ?? 'RS256', kid: 'test-kid' })
        .setIssuer(options.issuer ?? ISSUER)
        .setAudience(options.audience ?? AUDIENCE)
        .setIssuedAt();
      if (options.subject !== undefined) jwt.setSubject(options.subject);
      return jwt.setExpirationTime(options.expiresIn ?? '5m').sign(privateKey);
    },
  };
}

describe('TokenVerifier', () => {
  let keys: TestKeys;
  beforeAll(async () => {
    keys = await buildKeys();
  });

  it('accepts a token signed by the issuer with the right audience and returns the subject', async () => {
    const token = await keys.sign({ subject: 'user-1', roles: ['CUSTOMER'] });
    await expect(keys.verifier.verify(token)).resolves.toEqual({
      userId: 'user-1',
      roles: ['CUSTOMER'],
    });
  });

  it('refuses a token minted for another audience', async () => {
    // This is the MFA step-up case: same key, same issuer, different audience.
    const token = await keys.sign({ subject: 'user-1', audience: 'popelry-mfa' });
    await expect(keys.verifier.verify(token)).resolves.toBeNull();
  });

  it('refuses a token from another issuer', async () => {
    const token = await keys.sign({ subject: 'user-1', issuer: 'https://evil.example' });
    await expect(keys.verifier.verify(token)).resolves.toBeNull();
  });

  it('refuses an expired token', async () => {
    const token = await keys.sign({ subject: 'user-1', expiresIn: '-1s' });
    await expect(keys.verifier.verify(token)).resolves.toBeNull();
  });

  it('refuses a subjectless token', async () => {
    const token = await keys.sign({});
    await expect(keys.verifier.verify(token)).resolves.toBeNull();
  });

  it('refuses a token signed by a different key', async () => {
    const stranger = await generateKeyPair('RS256');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'test-kid' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject('user-1')
      .setExpirationTime('5m')
      .sign(stranger.privateKey);
    await expect(keys.verifier.verify(token)).resolves.toBeNull();
  });

  it('refuses an unsigned (alg: none) token', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'user-1', iss: ISSUER, aud: AUDIENCE }),
    ).toString('base64url');
    await expect(keys.verifier.verify(`${header}.${payload}.`)).resolves.toBeNull();
  });

  it('refuses every token when no key source is configured', async () => {
    const token = await keys.sign({ subject: 'user-1' });
    const unconfigured = new TokenVerifier({ keySource: null, issuer: ISSUER, audience: AUDIENCE });
    await expect(unconfigured.verify(token)).resolves.toBeNull();
  });

  it('refuses a missing or empty token', async () => {
    await expect(keys.verifier.verify(undefined)).resolves.toBeNull();
    await expect(keys.verifier.verify('')).resolves.toBeNull();
  });
});

describe('verifierFromEnv', () => {
  it('refuses connections when no backend or jwks URL is configured', async () => {
    // A gateway that cannot reach a key set must not fall back to accepting tokens.
    const verifier = verifierFromEnv({});
    await expect(verifier.verify('anything.at.all')).resolves.toBeNull();
  });
});

describe('tokenFromUrl', () => {
  it('reads the token query parameter', () => {
    expect(tokenFromUrl('/v1/ws?token=abc.def.ghi')).toBe('abc.def.ghi');
  });

  it('returns undefined when there is no token', () => {
    expect(tokenFromUrl('/v1/ws')).toBeUndefined();
    expect(tokenFromUrl(undefined)).toBeUndefined();
  });
});
