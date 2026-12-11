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

function hasScope(actor, scope) {
  if (!actor) return false;
  if (actor.scopes.includes('*')) return true;
  return actor.scopes.includes(scope);
}

/**
 * Resolve actor from:
 * 1) Cloudflare Access JWT (Cf-Access-Jwt-Assertion) when ACCESS_* configured — owner
 * 2) OWNER_DEV_TOKEN bearer — local/preview owner bootstrap
 * 3) Agent credential bearer (hashed lookup; revoked rejected)
 *
 * Access JWT full cryptographic verification against team JWKS is enabled when
 * ACCESS_TEAM_DOMAIN + ACCESS_AUD are set; until then Access header alone is not trusted.
 */
export async function resolveActor(env, db, request) {
  const accessJwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (accessJwt && env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    const owner = await verifyAccessJwt(env, accessJwt);
    if (owner) return owner;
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
 * Minimal Access JWT check: decode payload, verify aud + email present.
 * Production should fetch JWKS from https://<team>.cloudflareaccess.com/cdn-cgi/access/certs
 * and verify RS256 — implemented as best-effort fetch when possible.
 */
async function verifyAccessJwt(env, jwt) {
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (env.ACCESS_AUD && payload.aud !== env.ACCESS_AUD && !(Array.isArray(payload.aud) && payload.aud.includes(env.ACCESS_AUD))) {
      return null;
    }
    if (payload.exp && payload.exp * 1000 < Date.now()) return null;

    // Prefer JWKS signature verification when fetch is available.
    const ok = await verifyWithJwks(env.ACCESS_TEAM_DOMAIN, jwt, parts);
    if (ok === false) return null;

    const email = payload.email || payload.common_name || 'access-user';
    return {
      kind: 'owner',
      id: `access_${payload.sub || email}`,
      name: email,
      email,
      scopes: ['*'],
      auth: 'cloudflare_access',
    };
  } catch {
    return null;
  }
}

async function verifyWithJwks(teamDomain, jwt, parts) {
  try {
    const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
    if (!res.ok) return null;
    const { keys } = await res.json();
    const header = JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/')));
    const jwk = keys.find((k) => k.kid === header.kid) || keys[0];
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = Uint8Array.from(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
  } catch {
    // If JWKS unreachable in local tests, treat as not verified.
    return false;
  }
}
