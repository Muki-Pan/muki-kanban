#!/usr/bin/env node
/**
 * Phase 02D — GPT read-only bridge verify (D1–D4 automated).
 * D5 (real ChatGPT client) is recorded as BLOCKED unless WATERFALL_GPT_CLIENT_EVIDENCE=pass.
 * Never prints full tokens.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCOPE_TEMPLATES } from '../src/credentials.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8793;
const BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_01b_local';
const GPT = 'wf_agent_gpt_readonly_01b_local';
const EXPECTED_RO = [...SCOPE_TEMPLATES.readonly];

const results = {
  phase: '02D',
  verified: [],
  failed: [],
  notes: [],
  d5: { status: 'BLOCKED', reason: null },
};

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail: redact(detail) });
  else results.failed.push({ name, detail: redact(detail) });
}

function redact(value) {
  if (value == null) return value;
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  const cleaned = s.replace(/wf_[A-Za-z0-9_]+/g, 'wf_[redacted]').replace(/Bearer\s+[^\s"]+/gi, 'Bearer [redacted]');
  try {
    return typeof value === 'string' ? cleaned : JSON.parse(cleaned);
  } catch {
    return cleaned;
  }
}

async function api(token, method, p, body) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function mcp(token, method, params) {
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: root, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (b) => {
      out += b.toString();
    });
    child.stderr.on('data', (b) => {
      err += b.toString();
    });
    child.on('exit', (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd} ${args.join(' ')} => ${code}\n${err}\n${out}`));
    });
  });
}

async function prepareDb() {
  rmSync(path.join(root, '.wrangler', 'state'), { recursive: true, force: true });
  await run('npx', ['wrangler', 'd1', 'migrations', 'apply', 'waterfall-v3-preview', '--local', '-y']);
  await run('npx', ['wrangler', 'd1', 'execute', 'waterfall-v3-preview', '--local', '--file=./seeds/seed.sql', '-y']);
  await run('npx', [
    'wrangler',
    'd1',
    'execute',
    'waterfall-v3-preview',
    '--local',
    '--file=./seeds/seed.local-credentials.sql',
    '-y',
  ]);
}

function startDev() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'npx',
      ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT)],
      { cwd: root, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true }
    );
    let ready = false;
    const onChunk = (buf) => {
      const s = buf.toString();
      if (!ready && (s.includes('Ready') || s.includes('localhost') || s.includes(`:${PORT}`))) {
        ready = true;
        resolve(child);
      }
    };
    child.stdout.on('data', onChunk);
    child.stderr.on('data', onChunk);
    child.on('exit', (code) => {
      if (!ready) reject(new Error(`wrangler exited early: ${code}`));
    });
    setTimeout(() => {
      if (!ready) reject(new Error('wrangler start timeout'));
    }, 45000);
  });
}

async function main() {
  await prepareDb();
  const server = await startDev();
  await new Promise((r) => setTimeout(r, 1500));

  try {
    const health = await api(GPT, 'GET', '/health');
    assert(health.status === 200 && health.data.phase === '02D', 'D0.health_02D', health.data);
    assert(health.data.openapiReadonly === '/v1/openapi.readonly.json', 'D0.openapi_readonly_hint', health.data);

    // D4 scope matrix
    assert(
      JSON.stringify(EXPECTED_RO) === JSON.stringify(['tasks:read', 'evidence:read', 'handoff:read']),
      'D4.readonly_template_locked',
      EXPECTED_RO
    );

    // D1 reads
    const me = await api(GPT, 'GET', '/v1/me');
    assert(
      me.status === 200 &&
        me.data.actor?.kind === 'agent' &&
        EXPECTED_RO.every((s) => (me.data.actor.scopes || []).includes(s)) &&
        !(me.data.actor.scopes || []).some((s) =>
          ['tasks:claim', 'tasks:update', 'evidence:write', 'handoff:write', 'approvals:request'].includes(s)
        ),
      'D1.me_readonly_scopes',
      { scopes: me.data.actor?.scopes }
    );

    const list = await api(GPT, 'GET', '/v1/tasks?status=Ready');
    assert(list.status === 200 && Array.isArray(list.data.tasks), 'D1.list_tasks', {
      n: list.data.tasks?.length,
    });

    const ctx = await api(GPT, 'GET', '/v1/tasks/task_impl_claim/context?mode=brief');
    assert(ctx.status === 200 && ctx.data.agentBrief?.taskId === 'task_impl_claim', 'D1.context_brief', {
      title: ctx.data.agentBrief?.title,
    });

    // D2 writes forbidden
    const writes = [
      ['POST', '/v1/tasks/task_impl_claim/claim', {}],
      ['POST', '/v1/tasks/task_lease_recovery/claim/renew', {}],
      ['PATCH', '/v1/tasks/task_impl_claim', { body: 'nope' }],
      ['POST', '/v1/tasks/task_impl_claim/evidence', { summary: 'x' }],
      ['POST', '/v1/tasks/task_impl_claim/handoff', { context: { done: [] } }],
      ['POST', '/v1/tasks/task_risky_migrate/approvals', { note: 'x' }],
    ];
    for (const [method, p, body] of writes) {
      const r = await api(GPT, method, p, body);
      assert(
        r.status === 403 && r.data.error === 'forbidden_scope',
        `D2.write_denied:${method}:${p}`,
        r.data
      );
    }

    // MCP: tools/list filtered; claim denied
    const tools = await mcp(GPT, 'tools/list', {});
    const names = (tools.data.result?.tools || []).map((t) => t.name).sort();
    assert(
      tools.status === 200 &&
        names.includes('list_tasks') &&
        names.includes('get_task_context') &&
        !names.includes('claim_task') &&
        !names.includes('update_task'),
      'D2.mcp_tools_filtered',
      { names }
    );

    const claimMcp = await mcp(GPT, 'tools/call', {
      name: 'claim_task',
      arguments: { taskId: 'task_impl_claim' },
    });
    const claimText = claimMcp.data.result?.content?.[0]?.text || '';
    assert(
      claimMcp.status === 200 && claimMcp.data.result?.isError && claimText.includes('forbidden_scope'),
      'D2.mcp_claim_forbidden',
      { isError: claimMcp.data.result?.isError }
    );

    const listMcp = await mcp(GPT, 'tools/call', { name: 'list_tasks', arguments: { status: 'Ready' } });
    assert(listMcp.status === 200 && !listMcp.data.result?.isError, 'D1.mcp_list_ok', {});

    // D3 OpenAPI readonly
    const oa = await fetch(`${BASE}/v1/openapi.readonly.json`);
    const oaJson = await oa.json();
    const oaStr = JSON.stringify(oaJson);
    assert(oa.status === 200 && oaJson.info?.title?.includes('Read-only'), 'D3.openapi_readonly_served', {
      title: oaJson.info?.title,
    });
    assert(
      !oaStr.includes('wf_agent') && !oaStr.includes('Bearer wf_') && !/token_hash/.test(oaStr),
      'D3.no_secret_examples',
      { hasWf: /wf_/.test(oaStr) }
    );
    assert(
      oaJson.paths?.['/v1/tasks']?.get &&
        oaJson.paths?.['/v1/tasks/{taskId}/context']?.get &&
        !oaJson.paths?.['/v1/tasks/{taskId}/claim'],
      'D3.readonly_paths_only',
      { pathKeys: Object.keys(oaJson.paths || {}) }
    );
    assert(
      JSON.stringify(oaJson['x-waterfall-allowed-scopes']) === JSON.stringify(EXPECTED_RO),
      'D4.openapi_scopes_match_02a',
      oaJson['x-waterfall-allowed-scopes']
    );

    // Executor still has write tools (no regression)
    const execTools = await mcp(CURSOR, 'tools/list', {});
    const execNames = (execTools.data.result?.tools || []).map((t) => t.name);
    assert(execNames.includes('claim_task'), 'D4.executor_still_has_claim', { execNames });

    // D5 — real GPT client cannot be completed from this Cloud Agent environment.
    if (process.env.WATERFALL_GPT_CLIENT_EVIDENCE === 'pass') {
      results.d5 = {
        status: 'PASS',
        reason: 'Owner set WATERFALL_GPT_CLIENT_EVIDENCE=pass after real Custom GPT Actions call',
      };
      results.notes.push('D5 marked PASS via env evidence flag (human-attested).');
    } else {
      results.d5 = {
        status: 'BLOCKED',
        reason:
          'No ChatGPT / GPT Actions session available in this agent environment. Interface simulation is not accepted for D5. Human must import /v1/openapi.readonly.json into Custom GPT Actions with a readonly Bearer from the password manager and confirm listTasks + getTaskContext.',
      };
      results.notes.push('D5 BLOCKED — do not treat REST/MCP fixtures as GPT client proof.');
    }

    results.notes.push('Sites+MCP productization / Issues mirror deferred to Phase 03+.');
  } finally {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      try {
        server.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    }
  }

  const blob = JSON.stringify(results);
  assert(!blob.includes(GPT) && !blob.includes(CURSOR), 'D0.no_token_leak', { hasWfAgent: /wf_agent/.test(blob) });

  mkdirSync(path.join(root, 'results'), { recursive: true });
  writeFileSync(path.join(root, 'results', 'verify-gpt-readonly.json'), JSON.stringify(results, null, 2));

  // D5 BLOCKED does not fail the script exit — D1–D4 must pass; acceptance doc records D5.
  const failed = results.failed.length;
  console.log(
    JSON.stringify(
      {
        ok: failed === 0,
        verified: results.verified.length,
        failed,
        d5: results.d5.status,
        out: 'results/verify-gpt-readonly.json',
      },
      null,
      2
    )
  );
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
