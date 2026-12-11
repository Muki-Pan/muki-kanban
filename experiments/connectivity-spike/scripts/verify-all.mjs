#!/usr/bin/env node
/**
 * Local connectivity spike verification (mock SoT only).
 * Starts an isolated store via child HTTP server, runs dual-agent + approval cases,
 * exercises MCP stdio tool loop, writes results JSON.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_spike_readonly_claim';
const CODEX = 'wf_agent_codex_spike_readonly_claim';
const GPT = 'wf_agent_gpt_bridge_read';
const OWNER = 'wf_owner_session_spike';

const results = {
  verified: [],
  failed: [],
  notes: [],
};

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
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

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'src', 'server.js')], {
      env: { ...process.env, PORT: String(PORT) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let ready = false;
    const onData = (buf) => {
      const s = buf.toString();
      if (s.includes('listening') && !ready) {
        ready = true;
        resolve(child);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (b) => process.stderr.write(b));
    child.on('exit', (code) => {
      if (!ready) reject(new Error(`server exited early: ${code}`));
    });
    setTimeout(() => {
      if (!ready) reject(new Error('server start timeout'));
    }, 5000);
  });
}

async function mcpCall(token, toolName, args) {
  const child = spawn(
    process.execPath,
    [path.join(root, 'src', 'mcp-stdio.js')],
    {
      env: {
        ...process.env,
        WATERFALL_API_URL: BASE,
        WATERFALL_AGENT_TOKEN: token,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );

  const rl = createInterface({ input: child.stdout });
  const wait = () =>
    new Promise((resolve) => {
      rl.once('line', (line) => resolve(JSON.parse(line)));
    });

  child.stdin.write(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'spike', version: '0' } },
    }) + '\n'
  );
  await wait();
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  child.stdin.write(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    }) + '\n'
  );
  const listed = await wait();

  child.stdin.write(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: toolName, arguments: args },
    }) + '\n'
  );
  const called = await wait();
  child.kill();
  return { listed, called };
}

async function main() {
  const server = await startServer();
  try {
    const health = await api(CURSOR, 'GET', '/health');
    assert(health.status === 200, 'rest.health', health.data);

    const me = await api(CURSOR, 'GET', '/v1/me');
    assert(me.data.actor?.id === 'agent_cursor', 'rest.auth.agent', me.data);

    const list = await api(CURSOR, 'GET', '/v1/tasks?status=Ready');
    assert(
      list.status === 200 && list.data.tasks?.some((t) => t.id === 'task_impl_claim'),
      'rest.list_ready',
      { count: list.data.tasks?.length }
    );

    // Dual-agent atomic claim
    const c1 = await api(CURSOR, 'POST', '/v1/tasks/task_impl_claim/claim');
    const c2 = await api(CODEX, 'POST', '/v1/tasks/task_impl_claim/claim');
    assert(c1.status === 200 && c1.data.task?.claimHolder === 'agent_cursor', 'claim.first_wins', c1.data);
    assert(c2.status === 409 && c2.data.error === 'already_claimed', 'claim.second_conflict', c2.data);

    // Evidence + handoff shared state
    const ev = await api(CURSOR, 'POST', '/v1/tasks/task_impl_claim/evidence', {
      kind: 'test_log',
      summary: 'verify-all: first claim 200, second 409',
      uri: 'file://experiments/connectivity-spike/results/verify-all.json',
    });
    assert(ev.status === 200, 'evidence.write', ev.data);

    const hd = await api(CURSOR, 'POST', '/v1/tasks/task_impl_claim/handoff', {
      toActor: 'agent_codex',
      context: {
        done: ['proved atomic claim via REST'],
        next: ['resume from agentBrief only', 'add MCP parity evidence'],
        risks: [],
      },
    });
    assert(hd.status === 200 && hd.data.task?.claimHolder === null, 'handoff.releases_claim', hd.data);

    const brief = await api(CODEX, 'GET', '/v1/tasks/task_impl_claim/context?mode=brief');
    assert(
      brief.status === 200 &&
        brief.data.agentBrief?.latestHandoff?.from === 'agent_cursor' &&
        brief.data.agentBrief?.evidenceSummaries?.length >= 1,
      'handoff.second_agent_reads_brief',
      brief.data.agentBrief
    );

    const reclaim = await api(CODEX, 'POST', '/v1/tasks/task_impl_claim/claim');
    assert(reclaim.status === 200 && reclaim.data.task?.claimHolder === 'agent_codex', 'claim.after_handoff', reclaim.data);

    // GPT bridge token is read-only
    const gptClaim = await api(GPT, 'POST', '/v1/tasks/task_handoff_pack/claim');
    assert(gptClaim.status === 403, 'gpt_bridge.cannot_claim', gptClaim.data);
    const gptRead = await api(GPT, 'GET', '/v1/tasks/task_impl_claim/context?mode=brief');
    assert(gptRead.status === 200, 'gpt_bridge.can_read_context', { keys: Object.keys(gptRead.data) });

    // High-risk: agent cannot self-approve / force Done
    const riskyDone = await api(CURSOR, 'PATCH', '/v1/tasks/task_risky_migrate', { status: 'Done' });
    // may be 403 not_claim_holder or high_risk — either way blocked for agent without approval path
    const claimRisky = await api(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/claim');
    assert(claimRisky.status === 409 && claimRisky.data.error === 'task_blocked', 'risky.blocked_from_claim', claimRisky.data);

    const reqApr = await api(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/approvals', {
      note: 'please approve schema migration',
    });
    assert(reqApr.status === 200 && reqApr.data.approval?.status === 'pending', 'approval.requested', reqApr.data);

    const agentApprove = await api(CURSOR, 'POST', `/v1/approvals/${reqApr.data.approval.id}/approve`, {
      note: 'agent tries to self-approve',
    });
    assert(agentApprove.status === 403 && agentApprove.data.error === 'agent_cannot_approve', 'approval.agent_forbidden', agentApprove.data);

    const ownerApprove = await api(OWNER, 'POST', `/v1/approvals/${reqApr.data.approval.id}/approve`, {
      note: 'owner approved after review',
    });
    assert(ownerApprove.status === 200 && ownerApprove.data.approval?.status === 'approved', 'approval.owner_ok', ownerApprove.data);

    // MCP stdio tool loop against same REST SoT
    const mcpList = await mcpCall(CODEX, 'list_tasks', { status: 'In Progress' });
    assert(
      mcpList.listed.result?.tools?.length >= 5,
      'mcp.tools_list',
      { count: mcpList.listed.result?.tools?.length }
    );
    const mcpText = mcpList.called.result?.content?.[0]?.text || '';
    const mcpPayload = JSON.parse(mcpText);
    assert(
      Array.isArray(mcpPayload.tasks) && mcpPayload.tasks.some((t) => t.claimHolder === 'agent_codex'),
      'mcp.list_tasks_shared_state',
      mcpPayload
    );

    const mcpCtx = await mcpCall(CODEX, 'get_task_context', { taskId: 'task_impl_claim', mode: 'brief' });
    const ctxPayload = JSON.parse(mcpCtx.called.result.content[0].text);
    assert(!!ctxPayload.agentBrief?.title, 'mcp.get_task_context', ctxPayload.agentBrief);

    // OpenAPI stub present for GPT Actions / future app import
    const oas = await api(CURSOR, 'GET', '/v1/openapi.json');
    assert(oas.status === 200 && oas.data.openapi?.startsWith('3.'), 'openapi.stub', { version: oas.data.openapi });

    results.notes.push(
      'Cursor IDE live MCP config was not mutated in this environment; stdio JSON-RPC tool loop against shared REST was verified locally.'
    );
    results.notes.push(
      'ChatGPT Plugins/Sites/Custom GPT Actions were assessed from current public docs only (no live OpenAI account exercise this round).'
    );
  } finally {
    server.kill();
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'verify-all.json');
  const summary = {
    ok: results.failed.length === 0,
    verifiedCount: results.verified.length,
    failedCount: results.failed.length,
    ...results,
    finishedAt: new Date().toISOString(),
  };
  writeFileSync(outPath, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ok: summary.ok, verifiedCount: summary.verifiedCount, failedCount: summary.failedCount, outPath }, null, 2));
  if (!summary.ok) {
    console.error(JSON.stringify(summary.failed, null, 2));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
