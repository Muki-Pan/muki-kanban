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
import { ownerConsoleHtml } from './owner-console.js';
import { handleMcp } from './mcp.js';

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
        service: 'waterfall-v3-preview',
        phase: '02C',
        sot: 'd1',
        mcp: '/mcp',
        agentLoop: {
          claim: 'POST /v1/tasks/{id}/claim',
          renew: 'POST /v1/tasks/{id}/claim/renew',
          pendingApprovals: 'GET /owner/api/approvals/pending',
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
      version: '0.3.0',
      description:
        'Phase 02C: Agent loop (claim/lease/renew/evidence/handoff/approval) + MCP /mcp. GPT scopes remain read-only.',
    },
    servers: [{ url: origin }],
    paths: {
      '/mcp': {
        post: {
          operationId: 'mcpJsonRpc',
          description: 'MCP Streamable HTTP JSON mode (tools/list, tools/call). Bearer agent token.',
          responses: { '200': { description: 'JSON-RPC' } },
        },
      },
      '/owner/api/credentials': {
        get: { operationId: 'listCredentials', responses: { '200': { description: 'OK' } } },
        post: {
          operationId: 'mintCredential',
          responses: { '200': { description: 'OK once with token; Cache-Control no-store' } },
        },
      },
      '/owner/api/credentials/{id}/rotate': {
        post: { operationId: 'rotateCredential', responses: { '200': { description: 'OK once with token' } } },
      },
      '/owner/api/credentials/{id}/revoke': {
        post: { operationId: 'revokeCredential', responses: { '200': { description: 'OK' } } },
      },
      '/owner/api/approvals/pending': {
        get: {
          operationId: 'listPendingApprovals',
          description: 'Owner-only minimal pending approval list (Phase 02C D-6).',
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/tasks': { get: { operationId: 'listTasks', responses: { '200': { description: 'OK' } } } },
      '/v1/tasks/{taskId}/claim': {
        post: { operationId: 'claimTask', responses: { '200': { description: 'OK' }, '409': { description: 'already_claimed' } } },
      },
      '/v1/tasks/{taskId}/claim/renew': {
        post: { operationId: 'renewClaim', responses: { '200': { description: 'OK' } } },
      },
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
