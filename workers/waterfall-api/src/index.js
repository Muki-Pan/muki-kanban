import { resolveActor, requireScope } from './auth.js';
import {
  STATUSES,
  listTasks,
  getTask,
  getContext,
  claimTask,
  renewClaim,
  updateTask,
  addEvidence,
  addHandoff,
  requestApproval,
  decideApproval,
  revokeCredential,
} from './tasks.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Cf-Access-Jwt-Assertion',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function withActor(env, request, scope) {
  const actor = await resolveActor(env, env.DB, request);
  if (!actor) return { error: json({ error: 'unauthorized' }, 401) };
  if (actor.kind === 'revoked') return { error: json({ error: 'credential_revoked' }, 401) };
  if (scope && !requireScope(actor, scope)) {
    return { error: json({ error: 'forbidden_scope', required: scope }, 403) };
  }
  return { actor };
}

function mapTaskRow(row) {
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

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return json({}, 204);

    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'GET' && pathname === '/health') {
      return json({
        status: 'ok',
        service: 'waterfall-v3-preview',
        phase: '01B',
        sot: 'd1',
        kanban: STATUSES,
      });
    }

    if (request.method === 'GET' && pathname === '/v1/me') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      return json({ actor });
    }

    if (request.method === 'GET' && pathname === '/v1/tasks') {
      const { error } = await withActor(env, request, 'tasks:read');
      if (error) return error;
      const tasks = await listTasks(env.DB, {
        status: url.searchParams.get('status') || undefined,
        projectId: url.searchParams.get('projectId') || undefined,
      });
      return json({ tasks });
    }

    // /v1/tasks/:id/claim/renew
    const renewMatch = pathname.match(/^\/v1\/tasks\/([^/]+)\/claim\/renew$/);
    if (renewMatch && request.method === 'POST') {
      const taskId = decodeURIComponent(renewMatch[1]);
      const { actor, error } = await withActor(env, request, 'tasks:claim');
      if (error) return error;
      const result = await renewClaim(env.DB, env, taskId, actor);
      return json(result, result.ok ? 200 : result.code);
    }

    const taskMatch = pathname.match(
      /^\/v1\/tasks\/([^/]+)(?:\/(context|claim|evidence|handoff|approvals))?$/
    );
    if (taskMatch) {
      const taskId = decodeURIComponent(taskMatch[1]);
      const action = taskMatch[2] || null;

      if (request.method === 'GET' && !action) {
        const { error } = await withActor(env, request, 'tasks:read');
        if (error) return error;
        const row = await getTask(env.DB, taskId);
        if (!row) return json({ error: 'task_not_found' }, 404);
        return json({ task: mapTaskRow(row) });
      }

      if (request.method === 'GET' && action === 'context') {
        const { error } = await withActor(env, request, 'tasks:read');
        if (error) return error;
        const mode = url.searchParams.get('mode') || 'brief';
        const pack = await getContext(env.DB, env, taskId, mode);
        if (!pack) return json({ error: 'task_not_found' }, 404);
        return json(pack);
      }

      if (request.method === 'POST' && action === 'claim') {
        const { actor, error } = await withActor(env, request, 'tasks:claim');
        if (error) return error;
        const result = await claimTask(env.DB, env, taskId, actor);
        return json(result, result.ok ? 200 : result.code);
      }

      if (request.method === 'PATCH' && !action) {
        const { actor, error } = await withActor(env, request, 'tasks:update');
        if (error) return error;
        const body = await readJson(request);
        if (!body) return json({ error: 'invalid_json' }, 400);
        const result = await updateTask(env.DB, taskId, actor, body);
        return json(result, result.ok ? 200 : result.code);
      }

      if (request.method === 'POST' && action === 'evidence') {
        const { actor, error } = await withActor(env, request, 'evidence:write');
        if (error) return error;
        const body = await readJson(request);
        if (!body?.summary) return json({ error: 'summary_required' }, 400);
        const result = await addEvidence(env.DB, taskId, actor, body);
        return json(result, result.ok ? 200 : result.code);
      }

      if (request.method === 'POST' && action === 'handoff') {
        const { actor, error } = await withActor(env, request, 'handoff:write');
        if (error) return error;
        const body = await readJson(request);
        if (!body) return json({ error: 'invalid_json' }, 400);
        const result = await addHandoff(env.DB, taskId, actor, body);
        return json(result, result.ok ? 200 : result.code);
      }

      if (request.method === 'POST' && action === 'approvals') {
        const { actor, error } = await withActor(env, request, 'approvals:request');
        if (error) return error;
        const body = (await readJson(request)) || {};
        const result = await requestApproval(env.DB, taskId, actor, body.note);
        return json(result, result.ok ? 200 : result.code);
      }
    }

    const approvalMatch = pathname.match(/^\/v1\/approvals\/([^/]+)\/(approve|reject)$/);
    if (approvalMatch && request.method === 'POST') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const body = (await readJson(request)) || {};
      const decision = approvalMatch[2] === 'approve' ? 'approved' : 'rejected';
      const result = await decideApproval(
        env.DB,
        decodeURIComponent(approvalMatch[1]),
        actor,
        decision,
        body.note
      );
      return json(result, result.ok ? 200 : result.code);
    }

    const revokeMatch = pathname.match(/^\/v1\/credentials\/([^/]+)\/revoke$/);
    if (revokeMatch && request.method === 'POST') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const result = await revokeCredential(env.DB, decodeURIComponent(revokeMatch[1]), actor);
      return json(result, result.ok ? 200 : result.code);
    }

    if (request.method === 'GET' && pathname === '/v1/openapi.json') {
      return json(openApiStub(url.origin));
    }

    return json({ error: 'not_found', path: pathname }, 404);
  },
};

function openApiStub(origin) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Waterfall 3.0 Preview API',
      version: '0.1.0',
      description: 'Phase 01B D1-backed REST. GPT scopes this phase: read-only. Reserved: planning:write, review:write.',
    },
    servers: [{ url: origin }],
    paths: {
      '/v1/tasks': { get: { operationId: 'listTasks', responses: { '200': { description: 'OK' } } } },
      '/v1/tasks/{taskId}/context': {
        get: { operationId: 'getTaskContext', responses: { '200': { description: 'OK' } } },
      },
    },
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
    },
    security: [{ bearerAuth: [] }],
  };
}
