#!/usr/bin/env node
/**
 * Negative / positive unit tests for Access JWT fail-closed verification.
 * No network; RSA keypair + mock JWKS fetch.
 */
import { webcrypto } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAccessJwt } from '../src/auth.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = { verified: [], failed: [] };

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
}

function b64url(buf) {
  const b = Buffer.from(buf);
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generateKeyPair() {
  return webcrypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
}

async function jwkPublic(key) {
  const jwk = await webcrypto.subtle.exportKey('jwk', key);
  jwk.kid = 'test-kid-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  return jwk;
}

async function signJwt(privateKey, header, payload) {
  const h = b64url(Buffer.from(JSON.stringify(header)));
  const p = b64url(Buffer.from(JSON.stringify(payload)));
  const data = new TextEncoder().encode(`${h}.${p}`);
  const sig = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, data);
  return `${h}.${p}.${b64url(sig)}`;
}

function mockFetch(jwk, { ok = true, empty = false, throwErr = false } = {}) {
  return async () => {
    if (throwErr) throw new Error('jwks_unreachable');
    if (!ok) return { ok: false, status: 500, json: async () => ({}) };
    if (empty) return { ok: true, json: async () => ({ keys: [] }) };
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  };
}

async function main() {
  const { privateKey, publicKey } = await generateKeyPair();
  const jwk = await jwkPublic(publicKey);
  const team = 'example.cloudflareaccess.com';
  const aud = 'aud-test-123';
  const env = {
    ACCESS_TEAM_DOMAIN: team,
    ACCESS_AUD: aud,
    OWNER_EMAIL_ALLOWLIST: 'owner@example.com',
  };
  const now = Math.floor(Date.now() / 1000);
  const basePayload = {
    iss: `https://${team}`,
    aud,
    exp: now + 3600,
    email: 'owner@example.com',
    sub: 'user-sub-1',
  };
  const header = { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' };
  const goodJwt = await signJwt(privateKey, header, basePayload);

  // Positive
  const ok = await verifyAccessJwt(env, goodJwt, { fetch: mockFetch(jwk) });
  assert(ok?.kind === 'owner' && ok.auth === 'cloudflare_access', 'jwt.valid_owner', ok);

  const noAllow = await verifyAccessJwt(
    { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud },
    goodJwt,
    { fetch: mockFetch(jwk) }
  );
  assert(noAllow === null, 'jwt.allowlist_required', noAllow);

  const outsider = await signJwt(privateKey, header, { ...basePayload, email: 'other@example.com' });
  assert(
    (await verifyAccessJwt(env, outsider, { fetch: mockFetch(jwk) })) === null,
    'jwt.email_not_in_allowlist'
  );

  // Fail-closed cases
  const noSig = await verifyAccessJwt(env, goodJwt, { fetch: mockFetch(jwk, { throwErr: true }) });
  assert(noSig === null, 'jwt.jwks_fetch_throws', noSig);

  const badHttp = await verifyAccessJwt(env, goodJwt, { fetch: mockFetch(jwk, { ok: false }) });
  assert(badHttp === null, 'jwt.jwks_http_error', badHttp);

  const emptyKeys = await verifyAccessJwt(env, goodJwt, { fetch: mockFetch(jwk, { empty: true }) });
  assert(emptyKeys === null, 'jwt.jwks_empty_keys', emptyKeys);

  const wrongKidJwt = await signJwt(privateKey, { ...header, kid: 'other-kid' }, basePayload);
  const wrongKid = await verifyAccessJwt(env, wrongKidJwt, { fetch: mockFetch(jwk) });
  assert(wrongKid === null, 'jwt.kid_mismatch_no_fallback', wrongKid);

  const badIss = await signJwt(privateKey, header, { ...basePayload, iss: 'https://evil.example' });
  assert((await verifyAccessJwt(env, badIss, { fetch: mockFetch(jwk) })) === null, 'jwt.bad_iss');

  const badAud = await signJwt(privateKey, header, { ...basePayload, aud: 'wrong-aud' });
  assert((await verifyAccessJwt(env, badAud, { fetch: mockFetch(jwk) })) === null, 'jwt.bad_aud');

  const expired = await signJwt(privateKey, header, { ...basePayload, exp: now - 10 });
  assert((await verifyAccessJwt(env, expired, { fetch: mockFetch(jwk) })) === null, 'jwt.expired');

  const noExp = await signJwt(privateKey, header, { ...basePayload, exp: undefined });
  // JSON.stringify drops undefined — force missing exp
  const h = b64url(Buffer.from(JSON.stringify(header)));
  const p = b64url(Buffer.from(JSON.stringify({ iss: basePayload.iss, aud, email: 'a@b.c', sub: 's' })));
  const data = new TextEncoder().encode(`${h}.${p}`);
  const sig = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, data);
  const noExpJwt = `${h}.${p}.${b64url(sig)}`;
  assert((await verifyAccessJwt(env, noExpJwt, { fetch: mockFetch(jwk) })) === null, 'jwt.missing_exp');

  const noIdentity = await signJwt(privateKey, header, {
    iss: basePayload.iss,
    aud,
    exp: now + 100,
  });
  assert((await verifyAccessJwt(env, noIdentity, { fetch: mockFetch(jwk) })) === null, 'jwt.missing_identity');

  const other = await generateKeyPair();
  const forged = await signJwt(other.privateKey, header, basePayload);
  assert((await verifyAccessJwt(env, forged, { fetch: mockFetch(jwk) })) === null, 'jwt.bad_signature');

  assert((await verifyAccessJwt({}, goodJwt, { fetch: mockFetch(jwk) })) === null, 'jwt.access_unconfigured');

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const summary = {
    ok: results.failed.length === 0,
    verifiedCount: results.verified.length,
    failedCount: results.failed.length,
    ...results,
    finishedAt: new Date().toISOString(),
  };
  writeFileSync(path.join(outDir, 'verify-auth-jwt.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ok: summary.ok, verifiedCount: summary.verifiedCount, failedCount: summary.failedCount }, null, 2));
  if (!summary.ok) {
    console.error(JSON.stringify(summary.failed, null, 2));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
