import { ALL_AGENT_SCOPES, RESERVED_SCOPES, isLocalDevEnv } from './auth.js';
import { sha256Hex, newId, nowIso } from './crypto.js';

export const SCOPE_TEMPLATES = Object.freeze({
  // Stage B: actions:suggest is grantable but NOT in default executor —
  // pilot grants it only to the Cursor credential (local seed / explicit mint).
  executor: Object.freeze([
    'tasks:read',
    'tasks:claim',
    'tasks:update',
    'evidence:write',
    'handoff:write',
    'approvals:request',
  ]),
  readonly: Object.freeze(['tasks:read', 'evidence:read', 'handoff:read']),
});

const GRANTABLE = new Set(ALL_AGENT_SCOPES.filter((s) => !RESERVED_SCOPES.includes(s)));
const WRITE_SCOPES = new Set([
  'tasks:claim',
  'tasks:update',
  'evidence:write',
  'handoff:write',
  'approvals:request',
]);

/**
 * Credential management authz:
 * - Remote (not WATERFALL_ENV=local): only cloudflare_access
 * - Local explicit env: owner_dev_token or cloudflare_access
 * Access vars missing on remote still does NOT unlock DEV token.
 */
export function assertCredentialManager(actor, env = {}) {
  if (!actor || actor.kind !== 'owner') {
    return { ok: false, code: 403, error: 'owner_only' };
  }
  if (!isLocalDevEnv(env)) {
    if (actor.auth !== 'cloudflare_access') {
      return {
        ok: false,
        code: 403,
        error: 'access_owner_required',
        requiredAuth: 'cloudflare_access',
        got: actor.auth || null,
      };
    }
    return null;
  }
  if (actor.auth !== 'owner_dev_token' && actor.auth !== 'cloudflare_access') {
    return { ok: false, code: 403, error: 'owner_only' };
  }
  return null;
}

function mapCredential(row) {
  let scopes = [];
  try {
    scopes = JSON.parse(row.scopes_json || '[]');
  } catch {
    scopes = [];
  }
  return {
    id: row.id,
    name: row.name,
    scopes,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    status: row.revoked_at ? 'revoked' : 'active',
    revokedAt: row.revoked_at || null,
  };
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Cryptographically secure agent token (Web Crypto getRandomValues). */
export function generateAgentToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `wf_live_${b64url(bytes)}`;
}

/**
 * Resolve scopes from template and/or explicit list.
 * Reserved scopes are strictly forbidden (never grantable).
 */
export function resolveScopes({ template, scopes } = {}) {
  if (template != null && template !== 'executor' && template !== 'readonly') {
    return { ok: false, code: 400, error: 'invalid_template', allowed: ['executor', 'readonly'] };
  }

  const requested = Array.isArray(scopes) ? scopes : [];
  const reservedHit = requested.filter((s) => RESERVED_SCOPES.includes(s));
  if (reservedHit.length) {
    return { ok: false, code: 400, error: 'reserved_scopes_forbidden', reserved: reservedHit };
  }

  let resolved;
  if (template) {
    resolved = [...SCOPE_TEMPLATES[template]];
    if (requested.length > 0) {
      // Pilot Stage B: executor may explicitly add actions:suggest; still not in default template.
      const allowedExtra =
        template === 'executor' ? new Set(['actions:suggest']) : new Set();
      const extra = requested.filter((s) => !resolved.includes(s) && !allowedExtra.has(s));
      if (extra.length) {
        return { ok: false, code: 400, error: 'template_scope_mismatch', extra };
      }
      for (const s of requested) {
        if (allowedExtra.has(s) && !resolved.includes(s)) resolved.push(s);
      }
      if (template === 'readonly' && requested.some((s) => WRITE_SCOPES.has(s) || s === 'actions:suggest')) {
        return { ok: false, code: 400, error: 'readonly_cannot_include_write_scopes' };
      }
    }
  } else if (requested.length > 0) {
    resolved = [...requested];
  } else {
    return { ok: false, code: 400, error: 'scopes_or_template_required' };
  }

  const unknown = resolved.filter((s) => !GRANTABLE.has(s));
  if (unknown.length) {
    return { ok: false, code: 400, error: 'invalid_scopes', unknown };
  }

  return { ok: true, scopes: resolved };
}

export async function listCredentials(db, actor, env) {
  const denied = assertCredentialManager(actor, env);
  if (denied) return denied;
  const { results } = await db
    .prepare(
      `SELECT id, name, scopes_json, revoked_at, last_used_at, created_at
       FROM agent_credentials
       ORDER BY created_at ASC`
    )
    .all();
  return { ok: true, credentials: (results || []).map(mapCredential) };
}

/**
 * Mint a new credential row. Never reuses a revoked id (D-4 audit history).
 * INSERT is atomic; unique id/token_hash conflicts → 409.
 */
export async function mintCredential(db, actor, body = {}, env = {}) {
  const denied = assertCredentialManager(actor, env);
  if (denied) return denied;

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return { ok: false, code: 400, error: 'name_required' };

  const scopeRes = resolveScopes({ template: body.template, scopes: body.scopes });
  if (!scopeRes.ok) return scopeRes;

  const id =
    typeof body.id === 'string' && body.id.trim() ? body.id.trim() : newId('agent');
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
    return { ok: false, code: 400, error: 'invalid_id' };
  }

  const existing = await db.prepare(`SELECT id, revoked_at FROM agent_credentials WHERE id = ?`).bind(id).first();
  if (existing) {
    return {
      ok: false,
      code: 409,
      error: existing.revoked_at ? 'id_retired_use_new_id' : 'credential_exists',
      id,
    };
  }

  const token = generateAgentToken();
  const hash = await sha256Hex(token);
  const at = nowIso();
  const scopesJson = JSON.stringify(scopeRes.scopes);

  try {
    const result = await db
      .prepare(
        `INSERT INTO agent_credentials (id, owner_id, name, token_hash, scopes_json, revoked_at, last_used_at, created_at)
         VALUES (?, 'user_owner', ?, ?, ?, NULL, NULL, ?)`
      )
      .bind(id, name, hash, scopesJson, at)
      .run();
    if (!result?.success && result?.meta?.changes === 0) {
      return { ok: false, code: 409, error: 'credential_exists', id };
    }
  } catch (e) {
    const msg = String(e?.message || e);
    if (/UNIQUE|unique|constraint/i.test(msg)) {
      return { ok: false, code: 409, error: 'credential_exists', id };
    }
    throw e;
  }

  const row = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(id).first();
  return { ok: true, credential: mapCredential(row), token };
}

/**
 * D-1 daily rotate: same id, new hash. Conditional UPDATE keeps operation atomic.
 * Revoked rows cannot be rotated — mint a successor id instead (D-4).
 */
export async function rotateCredential(db, actor, credentialId, body = {}, env = {}) {
  const denied = assertCredentialManager(actor, env);
  if (denied) return denied;

  const row = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(credentialId).first();
  if (!row) return { ok: false, code: 404, error: 'credential_not_found' };
  if (row.revoked_at) {
    return { ok: false, code: 409, error: 'revoked_cannot_rotate_mint_successor', id: credentialId };
  }

  let scopes;
  if (body.template != null || (Array.isArray(body.scopes) && body.scopes.length > 0)) {
    const scopeRes = resolveScopes({ template: body.template, scopes: body.scopes });
    if (!scopeRes.ok) return scopeRes;
    scopes = scopeRes.scopes;
  } else {
    try {
      scopes = JSON.parse(row.scopes_json || '[]');
    } catch {
      scopes = [];
    }
  }

  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim() : row.name;

  const token = generateAgentToken();
  const hash = await sha256Hex(token);
  const at = nowIso();
  const prevHash = row.token_hash;

  const upd = await db
    .prepare(
      `UPDATE agent_credentials
       SET name = ?, token_hash = ?, scopes_json = ?, last_used_at = NULL
       WHERE id = ? AND revoked_at IS NULL AND token_hash = ?`
    )
    .bind(name, hash, JSON.stringify(scopes), credentialId, prevHash)
    .run();

  const changes = upd?.meta?.changes ?? upd?.meta?.rows_written;
  if (changes === 0) {
    return { ok: false, code: 409, error: 'rotate_conflict_retry' };
  }

  const fresh = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(credentialId).first();
  return {
    ok: true,
    credential: mapCredential(fresh),
    token,
    rotatedAt: at,
  };
}

export async function revokeCredential(db, credentialId, actor, env = {}) {
  const denied = assertCredentialManager(actor, env);
  if (denied) return denied;
  const row = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(credentialId).first();
  if (!row) return { ok: false, code: 404, error: 'credential_not_found' };
  if (row.revoked_at) return { ok: false, code: 409, error: 'already_revoked' };
  const at = nowIso();
  const upd = await db
    .prepare(`UPDATE agent_credentials SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`)
    .bind(at, credentialId)
    .run();
  const changes = upd?.meta?.changes ?? upd?.meta?.rows_written;
  if (changes === 0) return { ok: false, code: 409, error: 'already_revoked' };
  return { ok: true, id: credentialId, revokedAt: at };
}
