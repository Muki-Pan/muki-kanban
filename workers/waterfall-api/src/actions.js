/**
 * Stage B — Owner Action suggest (Agent) + read (Owner).
 * Bucket PATCH / Focus≤3 / Journal close → Stage C/D.
 */
import { newId, nowIso } from './crypto.js';

export const PILOT_PROJECT_ID = 'proj_waterfall_v3';

export const FIELD_LIMITS = Object.freeze({
  title: 200,
  reason: 500,
  suggestionKey: 128,
  /** Absolute http(s) Resume URL max length (chars). */
  resumeUrl: 2048,
});

const PRIORITIES = new Set(['high', 'medium', 'low']);
const USER_ORDER_STEP = 10;

/** Characters unsafe for later HTML/attr rendering of Resume links (stage C must still escape). */
const RESUME_UNSAFE_CHARS = /[\u0000-\u001F\u007F<>"'`\\]/;

/** Pilot allowlist: agents with actions:suggest may only target these projects. */
export function isProjectAllowedForSuggest(projectId) {
  return projectId === PILOT_PROJECT_ID;
}

export function deriveAgentPlatform(credentialId, credentialName) {
  const hay = `${credentialId || ''} ${credentialName || ''}`.toLowerCase();
  if (hay.includes('cursor')) return 'cursor';
  if (hay.includes('codex')) return 'codex';
  if (hay.includes('gpt') || hay.includes('chatgpt')) return 'chatgpt';
  return 'agent';
}

function mapActionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    reason: row.reason || '',
    suggestedPriority: row.suggested_priority,
    resumeUrl: row.resume_url ?? null,
    bucket: row.bucket,
    userOrder: row.user_order,
    phaseId: row.phase_id ?? null,
    sourceTaskId: row.source_task_id ?? null,
    suggestionKey: row.suggestion_key ?? null,
    agent: {
      id: row.agent_credential_id || 'unknown',
      name: row.agent_label || 'Agent',
      platform: row.agent_platform || 'agent',
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    endedAt: row.ended_at ?? null,
  };
}

function projectColor(projectId) {
  // Deterministic pastel from id — frontend may override.
  let h = 0;
  for (let i = 0; i < projectId.length; i++) h = (h * 31 + projectId.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue} 42% 46%)`;
}

function phaseState(row, index, activeIndex) {
  if (row.status === 'complete' || row.status === 'done') return 'complete';
  if (activeIndex >= 0) {
    if (index < activeIndex) return 'complete';
    if (index === activeIndex) return 'current';
    return 'upcoming';
  }
  if (row.status === 'active' || row.status === 'current') return 'current';
  return 'upcoming';
}

/**
 * Resume URL gate for Stage B suggest.
 * null / "" OK. Otherwise: absolute http(s), length-capped, no embedded credentials,
 * no control / HTML-special characters. Stage C UI must still escape when rendering.
 */
export function isAllowedResumeUrl(value) {
  if (value == null || value === '') return true;
  if (typeof value !== 'string') return false;
  const raw = value.trim();
  if (raw !== value) return false; // reject leading/trailing whitespace
  if (raw.length > FIELD_LIMITS.resumeUrl) return false;
  if (RESUME_UNSAFE_CHARS.test(raw)) return false;
  if (/\s/.test(raw)) return false;

  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  // Reject embedded credentials: https://user:pass@host/...
  if (u.username !== '' || u.password !== '') return false;
  if (!u.hostname) return false;
  return true;
}

/**
 * Append to Owner's global Inbox order (all projects).
 * Per-project max would scramble a multi-project Inbox sorted by user_order alone.
 */
async function nextInboxOrder(db) {
  const row = await db
    .prepare(
      `SELECT COALESCE(MAX(user_order), 0) AS max_order
       FROM owner_actions
       WHERE bucket = 'inbox'`
    )
    .first();
  return (row?.max_order || 0) + USER_ORDER_STEP;
}

async function getActionBySuggestionKey(db, projectId, suggestionKey) {
  return db
    .prepare(
      `SELECT * FROM owner_actions
       WHERE project_id = ? AND suggestion_key = ?
       LIMIT 1`
    )
    .bind(projectId, suggestionKey)
    .first();
}

/**
 * Agent POST /v1/actions — suggest into Inbox.
 * Authorized Agents only (not Owner). Idempotent on (project_id, suggestion_key).
 */
export async function suggestAction(db, actor, body = {}) {
  if (!actor || actor.kind === 'revoked') {
    return { ok: false, code: 401, error: 'unauthorized' };
  }
  // agent_credential_id FK → agent_credentials; Owner ids are not valid FK targets.
  if (actor.kind !== 'agent') {
    return { ok: false, code: 403, error: 'agent_only' };
  }

  if (body && (body.bucket != null || body.userOrder != null || body.endedAt != null)) {
    return { ok: false, code: 400, error: 'agent_cannot_set_bucket_or_order' };
  }

  const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
  if (!projectId) return { ok: false, code: 400, error: 'projectId_required' };

  if (!isProjectAllowedForSuggest(projectId)) {
    return { ok: false, code: 403, error: 'project_not_authorized', projectId };
  }

  const project = await db.prepare(`SELECT id FROM projects WHERE id = ?`).bind(projectId).first();
  if (!project) return { ok: false, code: 404, error: 'project_not_found' };

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) return { ok: false, code: 400, error: 'title_required' };
  if (title.length > FIELD_LIMITS.title) {
    return { ok: false, code: 400, error: 'title_too_long', max: FIELD_LIMITS.title };
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length > FIELD_LIMITS.reason) {
    return { ok: false, code: 400, error: 'reason_too_long', max: FIELD_LIMITS.reason };
  }

  const suggestedPriority =
    typeof body.suggestedPriority === 'string' ? body.suggestedPriority.trim() : '';
  if (!PRIORITIES.has(suggestedPriority)) {
    return {
      ok: false,
      code: 400,
      error: 'invalid_suggested_priority',
      allowed: [...PRIORITIES],
    };
  }

  let resumeUrl = null;
  if (body.resumeUrl != null && body.resumeUrl !== '') {
    if (typeof body.resumeUrl === 'string' && body.resumeUrl.length > FIELD_LIMITS.resumeUrl) {
      return { ok: false, code: 400, error: 'resume_url_too_long', max: FIELD_LIMITS.resumeUrl };
    }
    if (!isAllowedResumeUrl(body.resumeUrl)) {
      return { ok: false, code: 400, error: 'invalid_resume_url' };
    }
    resumeUrl = String(body.resumeUrl).trim();
  }

  const suggestionKeyRaw =
    typeof body.suggestionKey === 'string' ? body.suggestionKey.trim() : '';
  // Stage B product path requires a key (avoids unconstrained duplicates).
  if (!suggestionKeyRaw) {
    return { ok: false, code: 400, error: 'suggestionKey_required' };
  }
  if (suggestionKeyRaw.length > FIELD_LIMITS.suggestionKey) {
    return {
      ok: false,
      code: 400,
      error: 'suggestionKey_too_long',
      max: FIELD_LIMITS.suggestionKey,
    };
  }

  let phaseId = null;
  if (body.phaseId != null && body.phaseId !== '') {
    phaseId = String(body.phaseId).trim();
    const phase = await db
      .prepare(`SELECT id, project_id FROM phases WHERE id = ?`)
      .bind(phaseId)
      .first();
    if (!phase || phase.project_id !== projectId) {
      return { ok: false, code: 400, error: 'phase_not_in_project' };
    }
  }

  let sourceTaskId = null;
  if (body.sourceTaskId != null && body.sourceTaskId !== '') {
    sourceTaskId = String(body.sourceTaskId).trim();
    const task = await db
      .prepare(`SELECT id, project_id FROM tasks WHERE id = ?`)
      .bind(sourceTaskId)
      .first();
    if (!task || task.project_id !== projectId) {
      return { ok: false, code: 400, error: 'source_task_not_in_project' };
    }
  }

  // Identity ONLY from authenticated agent credential — ignore forged body agent* fields.
  const agentCredentialId = actor.id;
  const agentLabel = actor.name || actor.id;
  const agentPlatform = deriveAgentPlatform(actor.id, actor.name);

  const existing = await getActionBySuggestionKey(db, projectId, suggestionKeyRaw);
  if (existing) {
    // Idempotent hit: return same row; MUST NOT change bucket / user_order / ended_at.
    return { ok: true, action: mapActionRow(existing), idempotent: true };
  }

  const id = newId('act');
  const at = nowIso();
  const userOrder = await nextInboxOrder(db);

  try {
    await db
      .prepare(
        `INSERT INTO owner_actions (
           id, project_id, title, reason, suggested_priority, resume_url,
           bucket, user_order, phase_id, agent_credential_id, agent_label, agent_platform,
           source_task_id, suggestion_key, created_at, updated_at, ended_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'inbox', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .bind(
        id,
        projectId,
        title,
        reason,
        suggestedPriority,
        resumeUrl,
        userOrder,
        phaseId,
        agentCredentialId,
        agentLabel,
        agentPlatform,
        sourceTaskId,
        suggestionKeyRaw,
        at,
        at
      )
      .run();
  } catch (e) {
    const msg = String(e?.message || e);
    if (/UNIQUE|unique|constraint/i.test(msg)) {
      const raced = await getActionBySuggestionKey(db, projectId, suggestionKeyRaw);
      if (raced) {
        return { ok: true, action: mapActionRow(raced), idempotent: true };
      }
    }
    throw e;
  }

  const row = await db.prepare(`SELECT * FROM owner_actions WHERE id = ?`).bind(id).first();
  return { ok: true, action: mapActionRow(row), idempotent: false };
}

/**
 * Owner GET — actions + projects for Dashboard B read path.
 * Actions ordered by bucket then global user_order (stable across projects).
 */
export async function listOwnerDashboard(db, actor) {
  if (!actor || actor.kind !== 'owner') {
    return { ok: false, code: 403, error: 'owner_only' };
  }

  const { results: actionRows } = await db
    .prepare(
      `SELECT * FROM owner_actions
       ORDER BY
         CASE bucket
           WHEN 'inbox' THEN 0
           WHEN 'focus' THEN 1
           WHEN 'later' THEN 2
           WHEN 'done' THEN 3
           ELSE 4
         END,
         user_order ASC,
         created_at ASC`
    )
    .all();

  const { results: projectRows } = await db
    .prepare(`SELECT id, name FROM projects ORDER BY created_at ASC`)
    .all();

  const { results: phaseRows } = await db
    .prepare(
      `SELECT id, project_id, name, sort_order, status
       FROM phases
       ORDER BY project_id ASC, sort_order ASC, created_at ASC`
    )
    .all();

  const phasesByProject = new Map();
  for (const p of phaseRows || []) {
    if (!phasesByProject.has(p.project_id)) phasesByProject.set(p.project_id, []);
    phasesByProject.get(p.project_id).push(p);
  }

  const projects = (projectRows || []).map((proj) => {
    const phases = phasesByProject.get(proj.id) || [];
    const activeIndex = phases.findIndex(
      (ph) => ph.status === 'active' || ph.status === 'current'
    );
    return {
      id: proj.id,
      name: proj.name,
      color: projectColor(proj.id),
      phases: phases.map((ph, i) => ({
        id: ph.id,
        label: ph.name,
        state: phaseState(ph, i, activeIndex),
      })),
    };
  });

  return {
    ok: true,
    actions: (actionRows || []).map(mapActionRow),
    projects,
  };
}
