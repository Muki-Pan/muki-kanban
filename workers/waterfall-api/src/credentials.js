import { ALL_AGENT_SCOPES, RESERVED_SCOPES } from './auth.js';
import { sha256Hex, newId, nowIso } from './crypto.js';

export const SCOPE_TEMPLATES = Object.freeze({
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

function requireOwner(actor) {
  if (!actor || actor.kind !== 'owner') {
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

export function generateAgentToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `wf_live_${b64url(bytes)}`;
}

/**
 * Resolve scopes from template and/or explicit list.
 * Rejects unknown / reserved scopes; readonly template cannot include write scopes.
 */
export function resolveScopes({ template, scopes } = {}) {
  if (template != null && template !== 'executor' && template !== 'readonly') {
    return { ok: false, code: 400, error: 'invalid_template', allowed: ['executor', 'readonly'] };
  }

  let resolved;
  if (template) {
    resolved = [...SCOPE_TEMPLATES[template]];
    if (Array.isArray(scopes) && scopes.length > 0) {
      const extra = scopes.filter((s) => !resolved.includes(s));
      if (extra.length) {
        return { ok: false, code: 400, error: 'template_scope_mismatch', extra };
      }
      if (template === 'readonly' && scopes.some((s) => WRITE_SCOPES.has(s))) {
        return { ok: false, code: 400, error: 'readonly_cannot_include_write_scopes' };
      }
    }
  } else if (Array.isArray(scopes) && scopes.length > 0) {
    resolved = [...scopes];
  } else {
    return { ok: false, code: 400, error: 'scopes_or_template_required' };
  }

  const unknown = resolved.filter((s) => !GRANTABLE.has(s));
  if (unknown.length) {
    return {
      ok: false,
      code: 400,
      error: 'invalid_scopes',
      unknown,
      reserved: RESERVED_SCOPES.filter((s) => resolved.includes(s)),
    };
  }

  return { ok: true, scopes: resolved };
}

export async function listCredentials(db, actor) {
  const denied = requireOwner(actor);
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

export async function mintCredential(db, actor, body = {}) {
  const denied = requireOwner(actor);
  if (denied) return denied;

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return { ok: false, code: 400, error: 'name_required' };

  const scopeRes = resolveScopes({ template: body.template, scopes: body.scopes });
  if (!scopeRes.ok) return scopeRes;

  let id =
    typeof body.id === 'string' && body.id.trim()
      ? body.id.trim()
      : newId('agent');
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(id)) {
    return { ok: false, code: 400, error: 'invalid_id' };
  }

  const existing = await db.prepare(`SELECT id, revoked_at FROM agent_credentials WHERE id = ?`).bind(id).first();
  if (existing && !existing.revoked_at) {
    return { ok: false, code: 409, error: 'credential_exists', id };
  }

  const token = generateAgentToken();
  const hash = await sha256Hex(token);
  const at = nowIso();
  const ownerId = 'user_owner';
  const scopesJson = JSON.stringify(scopeRes.scopes);

  if (existing?.revoked_at) {
    await db
      .prepare(
        `UPDATE agent_credentials
         SET name = ?, token_hash = ?, scopes_json = ?, revoked_at = NULL, last_used_at = NULL
         WHERE id = ?`
      )
      .bind(name, hash, scopesJson, id)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO agent_credentials (id, owner_id, name, token_hash, scopes_json, revoked_at, last_used_at, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`
      )
      .bind(id, ownerId, name, hash, scopesJson, at)
      .run();
  }

  const row = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(id).first();
  return { ok: true, credential: mapCredential(row), token };
}

export async function rotateCredential(db, actor, credentialId, body = {}) {
  const denied = requireOwner(actor);
  if (denied) return denied;

  const row = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(credentialId).first();
  if (!row) return { ok: false, code: 404, error: 'credential_not_found' };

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

  await db
    .prepare(
      `UPDATE agent_credentials
       SET name = ?, token_hash = ?, scopes_json = ?, revoked_at = NULL, last_used_at = NULL
       WHERE id = ?`
    )
    .bind(name, hash, JSON.stringify(scopes), credentialId)
    .run();

  const fresh = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(credentialId).first();
  return {
    ok: true,
    credential: mapCredential(fresh),
    token,
    rotatedAt: at,
  };
}

export async function revokeCredential(db, credentialId, actor) {
  const denied = requireOwner(actor);
  if (denied) return denied;
  const row = await db.prepare(`SELECT * FROM agent_credentials WHERE id = ?`).bind(credentialId).first();
  if (!row) return { ok: false, code: 404, error: 'credential_not_found' };
  if (row.revoked_at) return { ok: false, code: 409, error: 'already_revoked' };
  const at = nowIso();
  await db.prepare(`UPDATE agent_credentials SET revoked_at = ? WHERE id = ?`).bind(at, credentialId).run();
  return { ok: true, id: credentialId, revokedAt: at };
}
