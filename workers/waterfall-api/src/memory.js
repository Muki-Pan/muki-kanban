import { projects, bindRepo, validateCheckpoint } from '../../../skills/waterfall/scripts/contract.mjs';
import { nowIso } from './crypto.js';

export const MEMORY_SCOPES = projects.flatMap(p => ['memory:read:' + p.id, 'memory:append:' + p.id]);

function fail(code, error, extra) {
  return { ok: false, code, error, ...extra };
}

// Scope names bind the operation to one project. Existing task credentials and
// the Owner console (cookie auth) never become memory clients implicitly.
async function authorizeMemory(db, actor, projectId, operation) {
  const project = projects.find(p => p.id === projectId);
  const scope = `memory:${operation}:${projectId}`;
  if (!project || actor?.kind !== 'agent' || !Array.isArray(actor.scopes) || !actor.scopes.includes(scope)) {
    return fail(403, 'forbidden_scope');
  }
  const owned = await db.prepare(
    `SELECT p.id FROM projects p JOIN agent_credentials a ON a.owner_id = p.owner_id
     WHERE p.id = ? AND a.id = ? AND a.revoked_at IS NULL`
  ).bind(projectId, actor.id).first();
  return owned ? { ok: true, project } : fail(404, 'project_not_found');
}

async function readMemory(db, project) {
  const { results } = await db.prepare(
    `SELECT version, payload_json, saved_at FROM project_checkpoints
     WHERE project_id = ? ORDER BY version DESC LIMIT 10`
  ).bind(project.id).all();
  const entries = results.map(row => ({
    version: row.version, savedAt: row.saved_at, checkpoint: JSON.parse(row.payload_json),
  }));
  return { ok: true, projectId: project.id, version: entries[0]?.version || 0, entries };
}

async function appendCheckpoint(db, actor, project, checkpoint) {
  const field = validateCheckpoint(project, checkpoint);
  if (field) return fail(400, 'invalid_checkpoint', { field });

  // Canonical flat JSON makes a replay independent of client key order.
  const payload = JSON.stringify(checkpoint, Object.keys(checkpoint).sort());
  const { id, baseVersion } = checkpoint;
  const [write, lookup] = await db.batch([
    db.prepare(
      `INSERT INTO project_checkpoints (project_id, version, request_id, credential_id, payload_json, saved_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE COALESCE((SELECT MAX(version) FROM project_checkpoints WHERE project_id = ?), 0) = ?
       ON CONFLICT DO NOTHING`
    ).bind(project.id, baseVersion + 1, id, actor.id, payload, nowIso(), project.id, baseVersion),
    db.prepare(
      `SELECT version, payload_json, saved_at, credential_id FROM project_checkpoints
       WHERE project_id = ? AND request_id = ?`
    ).bind(project.id, id),
  ]);
  const saved = lookup.results[0];
  if (!saved) return fail(409, 'memory_version_conflict');
  if (saved.credential_id !== actor.id || saved.payload_json !== payload) return fail(409, 'checkpoint_id_conflict');
  return { ok: true, projectId: project.id, id, version: saved.version, savedAt: saved.saved_at, replay: !write.meta.changes };
}

export async function memoryRequest(db, actor, projectId, request, lyricRepo) {
  const read = request.method === 'GET';
  if (!read && request.method !== 'POST') return fail(405, 'method_not_allowed');
  const access = await authorizeMemory(db, actor, projectId, read ? 'read' : 'append');
  if (!access.ok) return access;
  const project = bindRepo(access.project, lyricRepo);
  if (!project.repo) return fail(404, 'project_not_found');
  if (read) return readMemory(db, project);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return fail(415, 'json_required');
  }
  if (!request.body) return fail(400, 'invalid_json');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  let checkpoint;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) {
        await reader.cancel();
        return fail(413, 'checkpoint_too_large');
      }
      text += decoder.decode(value, { stream: true });
    }
    checkpoint = JSON.parse(text + decoder.decode());
  } catch {
    return fail(400, 'invalid_json');
  } finally {
    reader.releaseLock();
  }
  return appendCheckpoint(db, actor, project, checkpoint);
}
