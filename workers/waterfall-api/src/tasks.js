import { newId, nowIso, addSecondsIso } from './crypto.js';
import { buildAgentBrief } from './brief.js';

export const STATUSES = Object.freeze(['Backlog', 'Ready', 'In Progress', 'Review', 'Done']);

function mapTask(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id,
    phaseId: row.phase_id,
    title: row.title,
    body: row.body,
    status: row.status,
    priority: row.priority,
    blocked: !!row.blocked,
    blockedReason: row.blocked_reason,
    claimHolder: row.claim_holder,
    claimVersion: row.claim_version,
    claimExpiresAt: row.claim_expires_at,
    risk: row.risk,
    githubIssueId: row.github_issue_id,
    acceptance: JSON.parse(row.acceptance_json || '[]'),
    requirements: JSON.parse(row.requirements_json || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function leaseSeconds(env) {
  const n = Number(env.CLAIM_LEASE_SECONDS || 3600);
  return Number.isFinite(n) && n > 0 ? n : 3600;
}

function claimActive(task, now = Date.now()) {
  if (!task.claim_holder) return false;
  if (!task.claim_expires_at) return true;
  return new Date(task.claim_expires_at).getTime() > now;
}

async function pendingApproval(db, taskId) {
  return db
    .prepare(
      `SELECT id FROM approvals WHERE subject_type = 'task' AND subject_id = ? AND status = 'pending' LIMIT 1`
    )
    .bind(taskId)
    .first();
}

async function hasApprovedApproval(db, taskId) {
  return db
    .prepare(
      `SELECT id FROM approvals WHERE subject_type = 'task' AND subject_id = ? AND status = 'approved' LIMIT 1`
    )
    .bind(taskId)
    .first();
}

/** Owner Console (02C D-6): pending approvals only — not a full board. */
export async function listPendingApprovals(db, actor) {
  if (actor.kind !== 'owner') return { ok: false, code: 403, error: 'owner_only' };
  const { results } = await db
    .prepare(
      `SELECT a.id, a.subject_type, a.subject_id, a.status, a.requested_by, a.note, a.created_at,
              t.title AS task_title, t.risk AS task_risk, t.status AS task_status
       FROM approvals a
       LEFT JOIN tasks t ON t.id = a.subject_id AND a.subject_type = 'task'
       WHERE a.status = 'pending'
       ORDER BY a.created_at ASC
       LIMIT 100`
    )
    .all();
  return {
    ok: true,
    approvals: (results || []).map((row) => ({
      id: row.id,
      subjectType: row.subject_type,
      subjectId: row.subject_id,
      status: row.status,
      requestedBy: row.requested_by,
      note: row.note,
      createdAt: row.created_at,
      taskTitle: row.task_title || null,
      taskRisk: row.task_risk || null,
      taskStatus: row.task_status || null,
    })),
  };
}

async function writeEvent(db, taskId, type, actor, payload) {
  await db
    .prepare(
      `INSERT INTO task_events (id, task_id, type, actor, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(newId('evt'), taskId, type, actor, JSON.stringify(payload || {}), nowIso())
    .run();
}

export async function listTasks(db, { status, projectId } = {}) {
  let sql = `SELECT * FROM tasks WHERE 1=1`;
  const binds = [];
  if (projectId) {
    sql += ` AND project_id = ?`;
    binds.push(projectId);
  }
  if (status) {
    sql += ` AND status = ?`;
    binds.push(status);
  }
  sql += ` ORDER BY updated_at DESC`;
  const { results } = await db.prepare(sql).bind(...binds).all();
  return (results || []).map(mapTask);
}

export async function getTask(db, id) {
  const row = await db.prepare(`SELECT * FROM tasks WHERE id = ?`).bind(id).first();
  return row;
}

export async function getContext(db, env, taskId, mode = 'brief') {
  const task = await getTask(db, taskId);
  if (!task) return null;
  const evidence = await db
    .prepare(`SELECT * FROM evidence WHERE task_id = ? ORDER BY created_at DESC LIMIT 20`)
    .bind(taskId)
    .all();
  const handoffs = await db
    .prepare(`SELECT * FROM handoffs WHERE task_id = ? ORDER BY created_at DESC LIMIT 10`)
    .bind(taskId)
    .all();
  const approvals = await db
    .prepare(`SELECT * FROM approvals WHERE subject_type = 'task' AND subject_id = ? ORDER BY created_at DESC LIMIT 10`)
    .bind(taskId)
    .all();
  const evidenceRows = evidence.results || [];
  const handoffRows = handoffs.results || [];
  const latestHandoff = handoffRows[0] || null;
  const maxChars = Number(env.AGENT_BRIEF_MAX_CHARS || 1800);
  const agentBrief = buildAgentBrief(
    { task, latestHandoff, evidenceRows },
    { maxChars }
  );
  if (mode !== 'full') return { agentBrief };
  return {
    task: mapTask(task),
    evidence: evidenceRows,
    handoffs: handoffRows,
    approvals: approvals.results || [],
    agentBrief,
  };
}

/**
 * Atomic claim with lease. Uses conditional UPDATE so concurrent claims conflict.
 * Expired leases are reclaimable.
 */
export async function claimTask(db, env, taskId, actor) {
  const task = await getTask(db, taskId);
  if (!task) return { ok: false, code: 404, error: 'task_not_found' };
  if (task.blocked) return { ok: false, code: 409, error: 'task_blocked' };
  if (task.status === 'Done') return { ok: false, code: 409, error: 'task_done' };

  const now = Date.now();
  const active = claimActive(task, now);
  if (active && task.claim_holder && task.claim_holder !== actor.id) {
    return {
      ok: false,
      code: 409,
      error: 'already_claimed',
      claimHolder: task.claim_holder,
      claimVersion: task.claim_version,
      claimExpiresAt: task.claim_expires_at,
    };
  }

  const expires = addSecondsIso(leaseSeconds(env));
  const nextStatus = task.status === 'Backlog' || task.status === 'Ready' ? 'In Progress' : task.status;
  const updatedAt = nowIso();

  // Atomic: only if unclaimed, self, or expired.
  const result = await db
    .prepare(
      `UPDATE tasks
       SET claim_holder = ?,
           claim_version = claim_version + 1,
           claim_expires_at = ?,
           status = ?,
           updated_at = ?
       WHERE id = ?
         AND (
           claim_holder IS NULL
           OR claim_holder = ?
           OR (claim_expires_at IS NOT NULL AND claim_expires_at <= ?)
         )
         AND blocked = 0
         AND status != 'Done'`
    )
    .bind(actor.id, expires, nextStatus, updatedAt, taskId, actor.id, updatedAt)
    .run();

  if (!result.meta?.changes) {
    const again = await getTask(db, taskId);
    return {
      ok: false,
      code: 409,
      error: 'already_claimed',
      claimHolder: again?.claim_holder,
      claimVersion: again?.claim_version,
      claimExpiresAt: again?.claim_expires_at,
    };
  }

  const fresh = await getTask(db, taskId);
  await writeEvent(db, taskId, 'claimed', actor.id, {
    claimVersion: fresh.claim_version,
    claimExpiresAt: fresh.claim_expires_at,
    status: fresh.status,
  });
  return { ok: true, task: mapTask(fresh) };
}

export async function renewClaim(db, env, taskId, actor) {
  const task = await getTask(db, taskId);
  if (!task) return { ok: false, code: 404, error: 'task_not_found' };
  if (task.claim_holder !== actor.id) return { ok: false, code: 403, error: 'not_claim_holder' };
  if (!claimActive(task)) return { ok: false, code: 409, error: 'claim_expired' };

  const expires = addSecondsIso(leaseSeconds(env));
  const updatedAt = nowIso();
  await db
    .prepare(
      `UPDATE tasks SET claim_expires_at = ?, updated_at = ? WHERE id = ? AND claim_holder = ?`
    )
    .bind(expires, updatedAt, taskId, actor.id)
    .run();
  const fresh = await getTask(db, taskId);
  await writeEvent(db, taskId, 'claim_renewed', actor.id, { claimExpiresAt: expires });
  return { ok: true, task: mapTask(fresh) };
}

export async function updateTask(db, taskId, actor, patch) {
  const task = await getTask(db, taskId);
  if (!task) return { ok: false, code: 404, error: 'task_not_found' };

  if (patch.status && !STATUSES.includes(patch.status)) {
    return { ok: false, code: 400, error: 'invalid_status' };
  }

  // Strict claim-holder rule for agents (fix from 01A soft rule).
  if (actor.kind === 'agent') {
    if (!claimActive(task) || task.claim_holder !== actor.id) {
      return { ok: false, code: 403, error: 'not_claim_holder' };
    }
  }

  const pending = await pendingApproval(db, taskId);
  const locked = !!task.blocked || !!pending;

  // Approval lock: ordinary PATCH cannot clear block / force Done / change status while locked.
  if (actor.kind === 'agent' && locked) {
    const mutating =
      patch.status !== undefined ||
      patch.blocked !== undefined ||
      patch.priority !== undefined ||
      patch.risk !== undefined;
    if (mutating) {
      return { ok: false, code: 403, error: 'approval_lock_active' };
    }
  }

  // C3: high-risk status changes require at least one approved approval (agents only).
  if (actor.kind === 'agent' && patch.status !== undefined && task.risk === 'high') {
    const approved = await hasApprovedApproval(db, taskId);
    if (!approved) {
      return { ok: false, code: 403, error: 'high_risk_requires_human_approval' };
    }
  }

  // Agents must not bypass approval by setting blocked=false.
  if (actor.kind === 'agent' && patch.blocked === false && (task.blocked || pending)) {
    return { ok: false, code: 403, error: 'approval_lock_active' };
  }

  const title = patch.title !== undefined ? patch.title : task.title;
  const body = patch.body !== undefined ? patch.body : task.body;
  const priority = patch.priority !== undefined ? patch.priority : task.priority;
  let blocked = task.blocked;
  let blockedReason = task.blocked_reason;
  if (typeof patch.blocked === 'boolean' && actor.kind === 'owner') {
    blocked = patch.blocked ? 1 : 0;
    blockedReason = patch.blocked ? patch.blockedReason || task.blocked_reason : null;
  }
  const status = patch.status !== undefined ? patch.status : task.status;
  let claimHolder = task.claim_holder;
  let claimExpires = task.claim_expires_at;
  if (status === 'Done') {
    claimHolder = null;
    claimExpires = null;
  }
  const updatedAt = nowIso();

  await db
    .prepare(
      `UPDATE tasks SET title = ?, body = ?, priority = ?, blocked = ?, blocked_reason = ?,
        status = ?, claim_holder = ?, claim_expires_at = ?, updated_at = ? WHERE id = ?`
    )
    .bind(
      title,
      body,
      priority,
      blocked ? 1 : 0,
      blockedReason,
      status,
      claimHolder,
      claimExpires,
      updatedAt,
      taskId
    )
    .run();

  const fresh = await getTask(db, taskId);
  await writeEvent(db, taskId, 'updated', actor.id, { patch });
  return { ok: true, task: mapTask(fresh) };
}

export async function addEvidence(db, taskId, actor, { kind, summary, uri }) {
  const task = await getTask(db, taskId);
  if (!task) return { ok: false, code: 404, error: 'task_not_found' };
  if (actor.kind === 'agent' && (!claimActive(task) || task.claim_holder !== actor.id)) {
    return { ok: false, code: 403, error: 'not_claim_holder' };
  }
  const row = {
    id: newId('evd'),
    task_id: taskId,
    kind: kind || 'note',
    summary,
    uri: uri || null,
    created_by: actor.id,
    created_at: nowIso(),
  };
  await db
    .prepare(
      `INSERT INTO evidence (id, task_id, kind, summary, uri, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(row.id, row.task_id, row.kind, row.summary, row.uri, row.created_by, row.created_at)
    .run();
  await writeEvent(db, taskId, 'evidence_added', actor.id, { evidenceId: row.id, kind: row.kind });
  return { ok: true, evidence: row };
}

export async function addHandoff(db, taskId, actor, { toActor, context }) {
  const task = await getTask(db, taskId);
  if (!task) return { ok: false, code: 404, error: 'task_not_found' };
  if (actor.kind === 'agent' && (!claimActive(task) || task.claim_holder !== actor.id)) {
    return { ok: false, code: 403, error: 'not_claim_holder' };
  }
  const row = {
    id: newId('hnd'),
    task_id: taskId,
    from_actor: actor.id,
    to_actor: toActor || null,
    context_json: JSON.stringify(context || {}),
    created_at: nowIso(),
  };
  await db
    .prepare(
      `INSERT INTO handoffs (id, task_id, from_actor, to_actor, context_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(row.id, row.task_id, row.from_actor, row.to_actor, row.context_json, row.created_at)
    .run();

  // Release claim → Ready for next agent.
  await db
    .prepare(
      `UPDATE tasks SET claim_holder = NULL, claim_expires_at = NULL,
        status = CASE WHEN status = 'In Progress' THEN 'Ready' ELSE status END,
        updated_at = ? WHERE id = ?`
    )
    .bind(nowIso(), taskId)
    .run();

  const fresh = await getTask(db, taskId);
  await writeEvent(db, taskId, 'handoff', actor.id, { handoffId: row.id, toActor: row.to_actor });
  return { ok: true, handoff: row, task: mapTask(fresh) };
}

export async function requestApproval(db, taskId, actor, note) {
  const task = await getTask(db, taskId);
  if (!task) return { ok: false, code: 404, error: 'task_not_found' };
  const existing = await pendingApproval(db, taskId);
  if (existing) return { ok: false, code: 409, error: 'approval_already_pending', approvalId: existing.id };

  const row = {
    id: newId('apr'),
    subject_type: 'task',
    subject_id: taskId,
    status: 'pending',
    requested_by: actor.id,
    decided_by: null,
    note: note || null,
    created_at: nowIso(),
    decided_at: null,
  };
  await db
    .prepare(
      `INSERT INTO approvals (id, subject_type, subject_id, status, requested_by, decided_by, note, created_at, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      row.id,
      row.subject_type,
      row.subject_id,
      row.status,
      row.requested_by,
      row.decided_by,
      row.note,
      row.created_at,
      row.decided_at
    )
    .run();
  await db
    .prepare(
      `UPDATE tasks SET blocked = 1, blocked_reason = ?, updated_at = ? WHERE id = ?`
    )
    .bind('awaiting human approval', nowIso(), taskId)
    .run();
  await writeEvent(db, taskId, 'approval_requested', actor.id, { approvalId: row.id });
  const fresh = await getTask(db, taskId);
  return { ok: true, approval: row, task: mapTask(fresh) };
}

export async function decideApproval(db, approvalId, actor, decision, note) {
  if (actor.kind !== 'owner') return { ok: false, code: 403, error: 'agent_cannot_approve' };
  const row = await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(approvalId).first();
  if (!row) return { ok: false, code: 404, error: 'approval_not_found' };
  if (row.status !== 'pending') return { ok: false, code: 409, error: 'already_decided' };

  const decidedAt = nowIso();
  await db
    .prepare(
      `UPDATE approvals SET status = ?, decided_by = ?, decided_at = ?, note = COALESCE(?, note) WHERE id = ?`
    )
    .bind(decision, actor.id, decidedAt, note || null, approvalId)
    .run();

  if (row.subject_type === 'task') {
    if (decision === 'approved') {
      await db
        .prepare(
          `UPDATE tasks SET blocked = 0, blocked_reason = NULL, updated_at = ? WHERE id = ?`
        )
        .bind(decidedAt, row.subject_id)
        .run();
    } else {
      await db
        .prepare(
          `UPDATE tasks SET blocked = 1, blocked_reason = ?, updated_at = ? WHERE id = ?`
        )
        .bind(note || 'approval rejected', decidedAt, row.subject_id)
        .run();
    }
    await writeEvent(db, row.subject_id, 'approval_decided', actor.id, { approvalId, decision });
  }

  const freshApproval = await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(approvalId).first();
  const task = row.subject_type === 'task' ? mapTask(await getTask(db, row.subject_id)) : null;
  return { ok: true, approval: freshApproval, task };
}

/** @deprecated use credentials.js — re-exported for callers still importing from tasks */
export { revokeCredential } from './credentials.js';
