/**
 * Phase 02D — ChatGPT Actions / GPT read-only OpenAPI.
 * Import THIS document into Custom GPT Actions — never the full write surface.
 * No example secrets. Bearer = Owner-minted `readonly` template token only.
 */
import { SCOPE_TEMPLATES } from './credentials.js';

export function openApiReadonly(origin) {
  const ro = SCOPE_TEMPLATES.readonly;
  return {
    openapi: '3.1.0',
    info: {
      title: 'Waterfall 3.0 · GPT Read-only',
      version: '0.4.0',
      description: [
        'Phase 02D GPT read-only bridge.',
        'Scopes allowed: ' + ro.join(', ') + '.',
        'FORBIDDEN for this client: claim, update, evidence:write, handoff:write, approvals, Owner APIs.',
        'Reserved forever: planning:write, review:write.',
        'Auth: HTTP Bearer with a password-manager token minted via Owner Console template=readonly.',
        'Do not paste tokens into Git, chat, or this schema.',
        'Sites + MCP productization and Issues mirror → Phase 03+.',
      ].join(' '),
    },
    servers: [{ url: origin }],
    'x-waterfall-phase': '02D',
    'x-waterfall-scope-template': 'readonly',
    'x-waterfall-allowed-scopes': [...ro],
    'x-waterfall-security-note':
      'Read-only Actions surface. Write REST/MCP tools exist on the same Worker but MUST NOT be imported for GPT.',
    paths: {
      '/health': {
        get: {
          operationId: 'health',
          summary: 'Liveness (no auth)',
          security: [],
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      status: { type: 'string' },
                      phase: { type: 'string' },
                      sot: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/me': {
        get: {
          operationId: 'getMe',
          summary: 'Caller identity and scopes',
          responses: {
            '200': { description: 'Actor (kind=agent, readonly scopes)' },
            '401': { description: 'unauthorized / credential_revoked' },
          },
        },
      },
      '/v1/tasks': {
        get: {
          operationId: 'listTasks',
          summary: 'List tasks (filterable)',
          parameters: [
            {
              name: 'status',
              in: 'query',
              schema: {
                type: 'string',
                enum: ['Backlog', 'Ready', 'In Progress', 'Review', 'Done'],
              },
            },
            { name: 'projectId', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'OK' },
            '403': { description: 'forbidden_scope' },
          },
        },
      },
      '/v1/tasks/{taskId}/context': {
        get: {
          operationId: 'getTaskContext',
          summary: 'agentBrief (default) or full context pack',
          parameters: [
            { name: 'taskId', in: 'path', required: true, schema: { type: 'string' } },
            {
              name: 'mode',
              in: 'query',
              schema: { type: 'string', enum: ['brief', 'full'], default: 'brief' },
            },
          ],
          responses: {
            '200': { description: 'OK — prefer mode=brief for token budget' },
            '404': { description: 'task_not_found' },
            '403': { description: 'forbidden_scope' },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Readonly agent token from Owner Console (template=readonly). Placeholder only in docs.',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  };
}

/** Full surface stub — documents writes but GPT must use openApiReadonly. */
export function openApiFull(origin) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Waterfall 3.0 Preview API',
      version: '0.4.0',
      description: [
        'Phase 02D: REST + MCP. GPT clients MUST import /v1/openapi.readonly.json only.',
        'Executor Bearer may claim/update; readonly template cannot.',
        'Reserved: planning:write, review:write — never grantable.',
      ].join(' '),
    },
    servers: [{ url: origin }],
    'x-waterfall-phase': '02D',
    'x-waterfall-gpt-import': `${origin}/v1/openapi.readonly.json`,
    paths: {
      '/v1/openapi.readonly.json': {
        get: {
          operationId: 'getReadonlyOpenApi',
          security: [],
          description: 'ChatGPT Actions schema (read-only).',
          responses: { '200': { description: 'OpenAPI document' } },
        },
      },
      '/mcp': {
        post: {
          operationId: 'mcpJsonRpc',
          description: 'MCP JSON mode. Readonly tokens only see list_tasks + get_task_context.',
          responses: { '200': { description: 'JSON-RPC' } },
        },
      },
      '/v1/me': { get: { operationId: 'getMe', responses: { '200': { description: 'OK' } } } },
      '/v1/tasks': { get: { operationId: 'listTasks', responses: { '200': { description: 'OK' } } } },
      '/v1/tasks/{taskId}/context': {
        get: { operationId: 'getTaskContext', responses: { '200': { description: 'OK' } } },
      },
      '/v1/tasks/{taskId}/claim': {
        post: {
          operationId: 'claimTask',
          description: 'Executor only — GPT readonly → 403 forbidden_scope',
          responses: { '200': { description: 'OK' }, '403': { description: 'forbidden_scope' } },
        },
      },
      '/v1/tasks/{taskId}/claim/renew': {
        post: { operationId: 'renewClaim', responses: { '200': { description: 'OK' } } },
      },
      '/owner/api/credentials': {
        get: { operationId: 'listCredentials', responses: { '200': { description: 'Owner only' } } },
        post: { operationId: 'mintCredential', responses: { '200': { description: 'Owner only' } } },
      },
      '/owner/api/approvals/pending': {
        get: { operationId: 'listPendingApprovals', responses: { '200': { description: 'Owner only' } } },
      },
    },
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
    },
    security: [{ bearerAuth: [] }],
  };
}
