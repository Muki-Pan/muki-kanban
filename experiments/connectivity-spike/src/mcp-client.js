'use strict';

/**
 * Thin REST client used by the MCP stdio adapter.
 * Cursor / Codex would call MCP tools; tools mutate the shared mock SoT via REST.
 */

async function api(baseUrl, token, method, pathName, body) {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(data.error || `http_${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function createMcpToolRuntime({ baseUrl, token }) {
  return {
    async list_tasks({ status, projectId } = {}) {
      const q = new URLSearchParams();
      if (status) q.set('status', status);
      if (projectId) q.set('projectId', projectId);
      const qs = q.toString() ? `?${q}` : '';
      return api(baseUrl, token, 'GET', `/v1/tasks${qs}`);
    },
    async get_task_context({ taskId, mode = 'brief' }) {
      return api(baseUrl, token, 'GET', `/v1/tasks/${encodeURIComponent(taskId)}/context?mode=${mode}`);
    },
    async claim_task({ taskId }) {
      return api(baseUrl, token, 'POST', `/v1/tasks/${encodeURIComponent(taskId)}/claim`);
    },
    async update_task({ taskId, ...patch }) {
      return api(baseUrl, token, 'PATCH', `/v1/tasks/${encodeURIComponent(taskId)}`, patch);
    },
    async add_evidence({ taskId, kind, summary, uri }) {
      return api(baseUrl, token, 'POST', `/v1/tasks/${encodeURIComponent(taskId)}/evidence`, {
        kind,
        summary,
        uri,
      });
    },
    async add_handoff({ taskId, toActor, context }) {
      return api(baseUrl, token, 'POST', `/v1/tasks/${encodeURIComponent(taskId)}/handoff`, {
        toActor,
        context,
      });
    },
    async request_approval({ taskId, note }) {
      return api(baseUrl, token, 'POST', `/v1/tasks/${encodeURIComponent(taskId)}/approvals`, { note });
    },
  };
}

const TOOL_DEFS = [
  {
    name: 'list_tasks',
    description: 'List Waterfall tasks. Prefer filtering by status to reduce tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['Backlog', 'Ready', 'In Progress', 'Review', 'Done'] },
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
    description: 'Atomically claim a task. Returns 409 if another agent already holds it.',
    inputSchema: {
      type: 'object',
      required: ['taskId'],
      properties: { taskId: { type: 'string' } },
    },
  },
  {
    name: 'update_task',
    description: 'Update task fields. Cannot mark high-risk Done without human approval.',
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
];

module.exports = { createMcpToolRuntime, TOOL_DEFS };
