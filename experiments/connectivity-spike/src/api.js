'use strict';

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(Object.assign(new Error('invalid_json'), { code: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function bearer(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

function requireActor(store, req, res, scope) {
  const actor = store.resolveAuth(bearer(req));
  if (!actor) {
    json(res, 401, { error: 'unauthorized' });
    return null;
  }
  if (scope && !store.hasScope(actor, scope)) {
    json(res, 403, { error: 'forbidden_scope', required: scope });
    return null;
  }
  return actor;
}

async function handleRequest(store, req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const { pathname } = url;

  if (req.method === 'OPTIONS') {
    return json(res, 204, {});
  }

  if (req.method === 'GET' && pathname === '/health') {
    return json(res, 200, {
      status: 'ok',
      service: 'waterfall-connectivity-spike',
      sot: 'mock-memory (D1-shaped)',
      kanban: store.STATUSES,
    });
  }

  if (req.method === 'GET' && pathname === '/v1/me') {
    const actor = requireActor(store, req, res, null);
    if (!actor) return;
    return json(res, 200, { actor });
  }

  if (req.method === 'GET' && pathname === '/v1/tasks') {
    const actor = requireActor(store, req, res, 'tasks:read');
    if (!actor) return;
    const status = url.searchParams.get('status') || undefined;
    const projectId = url.searchParams.get('projectId') || undefined;
    return json(res, 200, { tasks: store.listTasks({ status, projectId }) });
  }

  const taskMatch = pathname.match(/^\/v1\/tasks\/([^/]+)(?:\/(context|claim|evidence|handoff|approvals))?$/);
  if (taskMatch) {
    const taskId = decodeURIComponent(taskMatch[1]);
    const action = taskMatch[2] || null;

    if (req.method === 'GET' && !action) {
      const actor = requireActor(store, req, res, 'tasks:read');
      if (!actor) return;
      const task = store.getTask(taskId);
      if (!task) return json(res, 404, { error: 'task_not_found' });
      return json(res, 200, { task });
    }

    if (req.method === 'GET' && action === 'context') {
      const actor = requireActor(store, req, res, 'tasks:read');
      if (!actor) return;
      const pack = store.getContextPack(taskId);
      if (!pack) return json(res, 404, { error: 'task_not_found' });
      // Prefer compact brief for agents to save tokens.
      const mode = url.searchParams.get('mode') || 'brief';
      return json(res, 200, mode === 'full' ? pack : { agentBrief: pack.agentBrief });
    }

    if (req.method === 'POST' && action === 'claim') {
      const actor = requireActor(store, req, res, 'tasks:claim');
      if (!actor) return;
      const result = store.claimTask(taskId, actor);
      if (!result.ok) return json(res, result.code, result);
      return json(res, 200, result);
    }

    if (req.method === 'PATCH' && !action) {
      const actor = requireActor(store, req, res, 'tasks:update');
      if (!actor) return;
      let body;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, { error: 'invalid_json' });
      }
      const result = store.updateTask(taskId, actor, body);
      if (!result.ok) return json(res, result.code, result);
      return json(res, 200, result);
    }

    if (req.method === 'POST' && action === 'evidence') {
      const actor = requireActor(store, req, res, 'evidence:write');
      if (!actor) return;
      let body;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, { error: 'invalid_json' });
      }
      if (!body.summary) return json(res, 400, { error: 'summary_required' });
      const result = store.addEvidence(taskId, actor, body);
      if (!result.ok) return json(res, result.code, result);
      return json(res, 200, result);
    }

    if (req.method === 'POST' && action === 'handoff') {
      const actor = requireActor(store, req, res, 'handoff:write');
      if (!actor) return;
      let body;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, { error: 'invalid_json' });
      }
      const result = store.addHandoff(taskId, actor, body);
      if (!result.ok) return json(res, result.code, result);
      return json(res, 200, result);
    }

    if (req.method === 'POST' && action === 'approvals') {
      const actor = requireActor(store, req, res, 'tasks:update');
      if (!actor) return;
      let body;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, { error: 'invalid_json' });
      }
      const result = store.requestApproval(taskId, actor, body.note);
      if (!result.ok) return json(res, result.code, result);
      return json(res, 200, result);
    }
  }

  const approvalMatch = pathname.match(/^\/v1\/approvals\/([^/]+)\/(approve|reject)$/);
  if (approvalMatch && req.method === 'POST') {
    const actor = requireActor(store, req, res, null);
    if (!actor) return;
    let body = {};
    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, { error: 'invalid_json' });
    }
    const decision = approvalMatch[2] === 'approve' ? 'approved' : 'rejected';
    const result = store.decideApproval(decodeURIComponent(approvalMatch[1]), actor, decision, body.note);
    if (!result.ok) return json(res, result.code, result);
    return json(res, 200, result);
  }

  if (req.method === 'GET' && pathname === '/v1/openapi.json') {
    return json(res, 200, openApiStub());
  }

  return json(res, 404, { error: 'not_found', path: pathname });
}

function openApiStub() {
  // Shape suitable for Custom GPT Actions / future ChatGPT app OpenAPI import.
  return {
    openapi: '3.1.0',
    info: {
      title: 'Waterfall Spike API',
      version: '0.1.0',
      description: 'Mock REST surface mirroring planned Workers+D1 API',
    },
    servers: [{ url: 'http://127.0.0.1:8788' }],
    paths: {
      '/v1/tasks': {
        get: {
          operationId: 'listTasks',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string' } },
            { name: 'projectId', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/tasks/{taskId}/context': {
        get: {
          operationId: 'getTaskContext',
          parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/v1/tasks/{taskId}/claim': {
        post: {
          operationId: 'claimTask',
          parameters: [{ name: 'taskId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' }, '409': { description: 'Conflict' } },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    security: [{ bearerAuth: [] }],
  };
}

module.exports = { handleRequest };
