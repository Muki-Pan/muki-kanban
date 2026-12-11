import { sha256Hex, nowIso } from './crypto.js';

/** Reserved scopes for later phases — may appear in schema/docs but are not granted to GPT seed. */
export const RESERVED_SCOPES = Object.freeze(['planning:write', 'review:write']);

export const ALL_AGENT_SCOPES = Object.freeze([
  'tasks:read',
  'tasks:claim',
  'tasks:update',
  'evidence:read',
  'evidence:write',
  'handoff:read',
  'handoff:write',
  'approvals:request',
  ...RESERVED_SCOPES,
]);

function bearer(request) {
  const h = request.headers.get('Authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

/** Access JWT from gateway header, or CF_Authorization cookie (Owner Console on unprotected /v1 paths). */
function accessJwtFromRequest(request) {
  const header = request.headers.get('Cf-Access-Jwt-Assertion');
  if (header) return header;
  const cookie = request.headers.get('Cookie') || '';
  const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie);
  return m ? decodeURIComponent(m[1].trim()) : null;
}

function hasScope(actor, scope) {
  if (!actor) return false;
  if (actor.scopes.includes('*')) return true;
  return actor.scopes.includes(scope);
}

function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJwtJson(part) {
  const json = new TextDecoder().decode(b64urlToBytes(part));
  return JSON.parse(json);
}

/**
 * Resolve actor from independent paths (must not block each other):
 * 1) Cloudflare Access JWT — only when ACCESS_TEAM_DOMAIN + ACCESS_AUD set; fail-closed
 * 2) Else OWNER_DEV_TOKEN bearer (bootstrap owner)
 * 3) Else Agent credential bearer (hashed; revoked rejected)
 *
 * Invalid Access JWT never grants owner. Request may still authenticate via Agent Bearer.
 */
export async function resolveActor(env, db, request, deps = {}) {
  const accessJwt = accessJwtFromRequest(request);
  if (accessJwt) {
    if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
      const owner = await verifyAccessJwt(env, accessJwt, deps);
      if (owner) return owner;
      // Fail-closed for Access: do not treat as owner. Fall through to Agent Bearer only.
    }
    // Access present but Access not configured → ignore, try Bearer.
  }

  const token = bearer(request);
  if (!token) return null;

  if (env.OWNER_DEV_TOKEN && token === env.OWNER_DEV_TOKEN) {
    return {
      kind: 'owner',
      id: 'user_owner',
      name: 'Owner',
      scopes: ['*'],
      auth: 'owner_dev_token',
    };
  }

  const hash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT id, name, scopes_json, revoked_at FROM agent_credentials WHERE token_hash = ? LIMIT 1`
    )
    .bind(hash)
    .first();

  if (!row) return null;
  if (row.revoked_at) {
    return { kind: 'revoked', id: row.id, error: 'credential_revoked' };
  }

  await db
    .prepare(`UPDATE agent_credentials SET last_used_at = ? WHERE id = ?`)
    .bind(nowIso(), row.id)
    .run();

  let scopes = [];
  try {
    scopes = JSON.parse(row.scopes_json || '[]');
  } catch {
    scopes = [];
  }

  return {
    kind: 'agent',
    id: row.id,
    name: row.name,
    scopes,
    auth: 'agent_credential',
  };
}

export function requireScope(actor, scope) {
  if (!actor || actor.kind === 'revoked') return false;
  return hasScope(actor, scope);
}

/**
 * Fail-closed Access JWT verification.
 * Requires: RS256 signature via JWKS kid match, iss, aud, exp, and owner identity (email/sub).
 * JWKS fetch failure, missing kid, bad signature, or claim mismatch → null (deny).
 */
export async function verifyAccessJwt(env, jwt, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();

  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const parts = String(jwt || '').split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = decodeJwtJson(parts[0]);
    payload = decodeJwtJson(parts[1]);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256') return null;
  if (!header.kid || typeof header.kid !== 'string') return null;

  const expectedIss = `https://${env.ACCESS_TEAM_DOMAIN}`;
  if (payload.iss !== expectedIss) return null;

  const audOk =
    payload.aud === env.ACCESS_AUD ||
    (Array.isArray(payload.aud) && payload.aud.includes(env.ACCESS_AUD));
  if (!audOk) return null;

  if (typeof payload.exp !== 'number') return null;
  if (payload.exp * 1000 <= nowMs) return null;

  const email = payload.email || payload.common_name || null;
  const sub = payload.sub || null;
  if (!email && !sub) return null;

  const verified = await verifySignatureWithJwks(env.ACCESS_TEAM_DOMAIN, header.kid, parts, fetchImpl);
  if (verified !== true) return null;

  return {
    kind: 'owner',
    id: `access_${sub || email}`,
    name: email || sub,
    email: email || undefined,
    scopes: ['*'],
    auth: 'cloudflare_access',
  };
}

async function verifySignatureWithJwks(teamDomain, kid, parts, fetchImpl) {
  let keys;
  try {
    const res = await fetchImpl(`https://${teamDomain}/cdn-cgi/access/certs`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const body = await res.json();
    keys = body?.keys;
    if (!Array.isArray(keys) || keys.length === 0) return false;
  } catch {
    return false;
  }

  const jwk = keys.find((k) => k && k.kid === kid);
  if (!jwk) return false;

  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = b64urlToBytes(parts[2]);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
    return ok === true;
  } catch {
    return false;
  }
}
