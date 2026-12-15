import { resolveActor, requireScope } from './auth.js';
import {
  STATUSES,
  listTasks,
  getTask,
  getContext,
  claimTask,
  renewClaim,
  listPendingApprovals,
  updateTask,
  addEvidence,
  addHandoff,
  requestApproval,
  decideApproval,
} from './tasks.js';
import {
  listCredentials,
  mintCredential,
  rotateCredential,
  revokeCredential,
} from './credentials.js';
import { suggestAction, listOwnerDashboard } from './actions.js';
import { ownerConsoleHtml } from './owner-console.js';
import { handleMcp } from './mcp.js';
import { openApiFull, openApiReadonly } from './openapi-readonly.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers':
        'Authorization, Content-Type, Cf-Access-Jwt-Assertion, X-Waterfall-Owner',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    },
  });
}

/** Credential responses: never cache; no CORS * (same-origin / Access only). */
function ownerJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/** CSRF: mutating owner APIs require custom header (not sent by simple cross-site forms). */
function requireOwnerCsrf(request) {
  if (request.headers.get('X-Waterfall-Owner') !== '1') {
    return ownerJson({ error: 'csrf_header_required' }, 403);
  }
  const origin = request.headers.get('Origin');
  if (origin) {
    try {
      if (new URL(origin).origin !== new URL(request.url).origin) {
        return ownerJson({ error: 'csrf_origin_mismatch' }, 403);
      }
    } catch {
      return ownerJson({ error: 'csrf_origin_invalid' }, 403);
    }
  }
  return null;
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

    if (request.method === 'GET' && (pathname === '/owner' || pathname === '/owner/')) {
      return html(ownerConsoleHtml());
    }

    // Identity for Owner Console — under /owner Access path (do not use /v1/me for login).
    if (request.method === 'GET' && pathname === '/owner/api/me') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      if (actor.kind !== 'owner') {
        return ownerJson({ error: 'owner_only' }, 403);
      }
      return ownerJson({ actor });
    }

    if (pathname === '/mcp' || pathname.startsWith('/mcp/')) {
      return handleMcp(env, request);
    }

    if (request.method === 'GET' && pathname === '/health') {
      return json({
        status: 'ok',
        service: env.SERVICE_NAME || 'waterfall-v3-preview',
        phase: '02D',
        actionLoop: 'B',
        sot: 'd1',
        mcp: '/mcp',
        openapiReadonly: '/v1/openapi.readonly.json',
        agentLoop: {
          claim: 'POST /v1/tasks/{id}/claim',
          renew: 'POST /v1/tasks/{id}/claim/renew',
          pendingApprovals: 'GET /owner/api/approvals/pending',
        },
        ownerActions: {
          suggest: 'POST /v1/actions',
          read: 'GET /owner/api/actions',
          dashboard: 'GET /owner/api/dashboard',
        },
        kanban: STATUSES,
      });
    }

    if (request.method === 'GET' && pathname === '/v1/me') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      return json({ actor });
    }

    // Credential management lives under /owner/api/* (Access path aligned). Legacy /v1/credentials → gone.
    if (pathname === '/v1/credentials' || pathname.startsWith('/v1/credentials/')) {
      return json(
        {
          error: 'moved',
          message: 'Credential management is under /owner/api/credentials (Access-aligned).',
        },
        410
      );
    }

    if (request.method === 'GET' && pathname === '/owner/api/credentials') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const result = await listCredentials(env.DB, actor, env);
      return ownerJson(result, result.ok ? 200 : result.code);
    }

    if (request.method === 'POST' && pathname === '/owner/api/credentials') {
      const csrf = requireOwnerCsrf(request);
      if (csrf) return csrf;
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const body = (await readJson(request)) || {};
      const result = await mintCredential(env.DB, actor, body, env);
      return ownerJson(result, result.ok ? 200 : result.code);
    }

    // Phase 02C D-6: minimal pending-approval list (Owner / Access path).
    if (request.method === 'GET' && pathname === '/owner/api/approvals/pending') {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const result = await listPendingApprovals(env.DB, actor);
      return ownerJson(result, result.ok ? 200 : result.code);
    }

    // Stage B — Owner read of suggested Actions (+ projects). Agent Bearer → 403.
    if (
      request.method === 'GET' &&
      (pathname === '/owner/api/actions' || pathname === '/owner/api/dashboard')
    ) {
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const result = await listOwnerDashboard(env.DB, actor);
      return ownerJson(result, result.ok ? 200 : result.code);
    }

    // Stage B — Agent suggest Action into Inbox (scope actions:suggest).
    if (request.method === 'POST' && pathname === '/v1/actions') {
      const { actor, error } = await withActor(env, request, 'actions:suggest');
      if (error) return error;
      const body = await readJson(request);
      if (!body) return json({ error: 'invalid_json' }, 400);
      const result = await suggestAction(env.DB, actor, body);
      if (!result.ok) return json(result, result.code);
      return json({ action: result.action, idempotent: !!result.idempotent }, 200);
    }

    // Stage C will own Owner PATCH. Stage B: Agent must not mutate buckets.
    const ownerActionPatch = pathname.match(/^\/owner\/api\/actions\/([^/]+)$/);
    if (ownerActionPatch && request.method === 'PATCH') {
      return ownerJson({ error: 'not_implemented', stage: 'C' }, 404);
    }
    if (request.method === 'PATCH' && pathname.match(/^\/v1\/actions\/([^/]+)$/)) {
      return json({ error: 'forbidden', message: 'Agents cannot PATCH action buckets' }, 403);
    }

    const ownerCredAction = pathname.match(/^\/owner\/api\/credentials\/([^/]+)\/(rotate|revoke)$/);
    if (ownerCredAction && request.method === 'POST') {
      const csrf = requireOwnerCsrf(request);
      if (csrf) return csrf;
      const { actor, error } = await withActor(env, request, null);
      if (error) return error;
      const id = decodeURIComponent(ownerCredAction[1]);
      if (ownerCredAction[2] === 'revoke') {
        const result = await revokeCredential(env.DB, id, actor, env);
        return ownerJson(result, result.ok ? 200 : result.code);
      }
      const body = (await readJson(request)) || {};
      const result = await rotateCredential(env.DB, actor, id, body, env);
      return ownerJson(result, result.ok ? 200 : result.code);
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

    if (request.method === 'GET' && pathname === '/v1/openapi.readonly.json') {
      return json(openApiReadonly(url.origin));
    }

    if (request.method === 'GET' && pathname === '/v1/openapi.json') {
      return json(openApiFull(url.origin));
    }

    return json({ error: 'not_found', path: pathname }, 404);
  },
};
