/**
 * Phase 02B/02D — thin MCP JSON-RPC over HTTP (Streamable-HTTP JSON mode).
 * Same D1 SoT as REST; Bearer agent auth + existing scopes.
 * 02D: tools/list is filtered to scopes the actor actually holds (readonly → read tools only).
 */
import { resolveActor, requireScope } from './auth.js';
import {
  listTasks,
  getContext,
  claimTask,
  updateTask,
  addEvidence,
  addHandoff,
  requestApproval,
} from './tasks.js';
import { suggestAction } from './actions.js';

export const MCP_TOOL_DEFS = Object.freeze([
  {
    name: 'list_tasks',
    description: 'List Waterfall tasks. Prefer filtering by status to reduce tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['Backlog', 'Ready', 'In Progress', 'Review', 'Done'],
        },
        projectId: { type: 'string' },
      },
    },
  },
  {
    name: 'get_task_context',
    description: 'Fetch compact agentBrief (default) or full context pack for a task.',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: {
        taskId: { type: 'string' },
        mode: { type: 'string', enum: ['brief', 'full'], default: 'brief' },
      },
    },
  },
  {
    name: 'claim_task',
    description: 'Atomically claim a task. Fails if another agent already holds it.',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: { taskId: { type: 'string' } },
    },
  },
  {
    name: 'update_task',
    description: 'Update task fields. High-risk / pending approval cannot bypass locks.',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string' },
        priority: { type: 'string' },
        blocked: { type: 'boolean' },
        blockedReason: { type: 'string' },
        title: { type: 'string' },
        body: { type: 'string' },
      },
    },
  },
  {
    name: 'add_evidence',
    description: 'Attach acceptance evidence summary (and optional URI) to a task.',
    inputSchema: {
      type: 'object',
      required: ['taskId', 'summary'],
      properties: {
        taskId: { type: 'string' },
        kind: { type: 'string' },
        summary: { type: 'string' },
        uri: { type: 'string' },
      },
    },
  },
  {
    name: 'add_handoff',
    description: 'Write minimal handoff context and release claim for the next agent.',
    inputSchema: {
      type: 'object',
      required: ['taskId', 'context'],
      properties: {
        taskId: { type: 'string' },
        toActor: { type: 'string' },
        context: { type: 'object' },
      },
    },
  },
  {
    name: 'request_approval',
    description: 'Request human approval for a high-risk action. Agents cannot approve.',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: {
        taskId: { type: 'string' },
        note: { type: 'string' },
      },
    },
  },
  {
    name: 'suggest_owner_action',
    description:
      'Suggest an Owner Action into Inbox (Stage B). Requires actions:suggest; idempotent on suggestionKey.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'title', 'suggestedPriority', 'suggestionKey'],
      properties: {
        projectId: { type: 'string' },
        title: { type: 'string' },
        reason: { type: 'string' },
        suggestedPriority: { type: 'string', enum: ['high', 'medium', 'low'] },
        resumeUrl: { type: ['string', 'null'] },
        phaseId: { type: 'string' },
        sourceTaskId: { type: 'string' },
        suggestionKey: { type: 'string' },
      },
    },
  },
]);

const TOOL_SCOPE = Object.freeze({
  list_tasks: 'tasks:read',
  get_task_context: 'tasks:read',
  claim_task: 'tasks:claim',
  update_task: 'tasks:update',
  add_evidence: 'evidence:write',
  add_handoff: 'handoff:write',
  request_approval: 'approvals:request',
  suggest_owner_action: 'actions:suggest',
});

function mcpJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    },
  });
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rpcError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: '2.0', id: id ?? null, error: err };
}

function toolText(payload, isError = false) {
  return {
    isError: !!isError,
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
  };
}

async function requireAgent(env, request) {
  const actor = await resolveActor(env, env.DB, request);
  if (!actor) return { error: mcpJson(rpcError(null, -32001, 'unauthorized'), 401) };
  if (actor.kind === 'revoked') {
    return { error: mcpJson(rpcError(null, -32001, 'credential_revoked'), 401) };
  }
  if (actor.kind !== 'agent' && actor.kind !== 'owner') {
    return { error: mcpJson(rpcError(null, -32001, 'unauthorized'), 401) };
  }
  return { actor };
}

async function callTool(env, actor, name, args = {}) {
  const scope = TOOL_SCOPE[name];
  if (!scope) return toolText({ error: 'unknown_tool', name }, true);
  if (!requireScope(actor, scope)) {
    return toolText({ error: 'forbidden_scope', required: scope }, true);
  }

  switch (name) {
    case 'list_tasks': {
      const tasks = await listTasks(env.DB, {
        status: args.status,
        projectId: args.projectId,
      });
      return toolText({ tasks });
    }
    case 'get_task_context': {
      if (!args.taskId) return toolText({ error: 'taskId_required' }, true);
      const pack = await getContext(env.DB, env, args.taskId, args.mode || 'brief');
      if (!pack) return toolText({ error: 'task_not_found' }, true);
      return toolText(pack);
    }
    case 'claim_task': {
      if (!args.taskId) return toolText({ error: 'taskId_required' }, true);
      const result = await claimTask(env.DB, env, args.taskId, actor);
      return toolText(result, !result.ok);
    }
    case 'update_task': {
      if (!args.taskId) return toolText({ error: 'taskId_required' }, true);
      const { taskId, ...patch } = args;
      const result = await updateTask(env.DB, taskId, actor, patch);
      return toolText(result, !result.ok);
    }
    case 'add_evidence': {
      if (!args.taskId || !args.summary) return toolText({ error: 'taskId_and_summary_required' }, true);
      const result = await addEvidence(env.DB, args.taskId, actor, {
        kind: args.kind,
        summary: args.summary,
        uri: args.uri,
      });
      return toolText(result, !result.ok);
    }
    case 'add_handoff': {
      if (!args.taskId || !args.context) return toolText({ error: 'taskId_and_context_required' }, true);
      const result = await addHandoff(env.DB, args.taskId, actor, {
        toActor: args.toActor,
        context: args.context,
      });
      return toolText(result, !result.ok);
    }
    case 'request_approval': {
      if (!args.taskId) return toolText({ error: 'taskId_required' }, true);
      const result = await requestApproval(env.DB, args.taskId, actor, args.note);
      return toolText(result, !result.ok);
    }
    case 'suggest_owner_action': {
      const result = await suggestAction(env.DB, actor, args);
      return toolText(result, !result.ok);
    }
    default:
      return toolText({ error: 'unknown_tool', name }, true);
  }
}

async function handleRpc(env, actor, msg) {
  const { id, method, params } = msg || {};

  if (method === 'initialize') {
    return mcpJson(
      rpcResult(id, {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: env.SERVICE_NAME || 'waterfall-v3-preview',
          version: '0.4.0',
          phase: '02D',
        },
      })
    );
  }

  if (method === 'notifications/initialized' || method === 'initialized' || method === 'notifications/cancelled') {
    return new Response(null, { status: 204 });
  }

  if (method === 'ping') {
    return mcpJson(rpcResult(id, {}));
  }

  if (method === 'tools/list') {
    const tools =
      actor.kind === 'owner'
        ? MCP_TOOL_DEFS
        : MCP_TOOL_DEFS.filter((t) => requireScope(actor, TOOL_SCOPE[t.name]));
    return mcpJson(rpcResult(id, { tools }));
  }

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    const result = await callTool(env, actor, name, args);
    return mcpJson(rpcResult(id, result));
  }

  if (id !== undefined) {
    return mcpJson(rpcError(id, -32601, `Method not found: ${method}`), 200);
  }
  return new Response(null, { status: 204 });
}

/**
 * MCP HTTP entry: POST JSON-RPC (single or batch). Requires Bearer agent/owner.
 */
export async function handleMcp(env, request) {
  if (request.method === 'OPTIONS') {
    return mcpJson({}, 204);
  }

  if (request.method === 'GET') {
    // Stateless JSON mode: no SSE stream. Advertise briefly for probes.
    return mcpJson({
      name: env.SERVICE_NAME || 'waterfall-v3-preview',
      phase: '02D',
      transport: 'streamable-http-json',
      tools: MCP_TOOL_DEFS.map((t) => t.name),
      auth: 'Authorization: Bearer <agent_token>',
      note: 'tools/list is scope-filtered per credential (readonly → list_tasks, get_task_context)',
    });
  }

  if (request.method === 'DELETE') {
    return mcpJson({ ok: true, note: 'stateless_no_session' });
  }

  if (request.method !== 'POST') {
    return mcpJson({ error: 'method_not_allowed' }, 405);
  }

  const { actor, error } = await requireAgent(env, request);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch {
    return mcpJson(rpcError(null, -32700, 'Parse error'), 400);
  }

  if (Array.isArray(body)) {
    const out = [];
    for (const msg of body) {
      const res = await handleRpc(env, actor, msg);
      if (res.status === 204) continue;
      out.push(await res.json());
    }
    return mcpJson(out);
  }

  return handleRpc(env, actor, body);
}
