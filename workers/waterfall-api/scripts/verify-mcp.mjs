#!/usr/bin/env node
/**
 * Phase 02B local MCP verification against wrangler --local.
 * Does not print full tokens.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8792;
const BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_01b_local';
const CODEX = 'wf_agent_codex_01b_local';
const GPT = 'wf_agent_gpt_readonly_01b_local';

const results = { verified: [], failed: [], notes: [] };

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (b) => {
      out += b;
    });
    child.stderr.on('data', (b) => {
      err += b;
    });
    child.on('exit', (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd} ${args.join(' ')}\n${err}\n${out}`));
    });
  });
}

async function prepareDb() {
  rmSync(path.join(root, '.wrangler', 'state'), { recursive: true, force: true });
  await run('npx', ['wrangler', 'd1', 'migrations', 'apply', 'waterfall-v3-preview', '--local', '-y']);
  await run('npx', [
    'wrangler',
    'd1',
    'execute',
    'waterfall-v3-preview',
    '--local',
    '--file=./seeds/seed.sql',
    '-y',
  ]);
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
      { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], detached: true }
    );
    let ready = false;
    const onChunk = (buf) => {
      const s = buf.toString();
      if (!ready && (s.includes('Ready') || s.includes(`:${PORT}`))) {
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

async function mcp(token, method, params, id = 1) {
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function parseToolPayload(rpc) {
  const text = rpc?.result?.content?.[0]?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function main() {
  await prepareDb();
  const server = await startDev();
  await new Promise((r) => setTimeout(r, 1500));

  try {
    const health = await fetch(`${BASE}/health`).then((r) => r.json());
    assert(
      (health.phase === '02B' || health.phase === '02C' || health.phase === '02D') && health.mcp === '/mcp',
      'health.phase_mcp',
      health
    );

    const noAuth = await fetch(`${BASE}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert(noAuth.status === 401, 'mcp.unauth_denied', { status: noAuth.status });

    const bad = await mcp('not-a-token', 'tools/list');
    assert(bad.status === 401, 'mcp.bad_token_denied', { status: bad.status });

    const listed = await mcp(CURSOR, 'tools/list');
    const names = (listed.data?.result?.tools || []).map((t) => t.name);
    assert(
      listed.status === 200 &&
        names.length === 8 &&
        names.includes('list_tasks') &&
        names.includes('claim_task') &&
        names.includes('suggest_owner_action'),
      'mcp.tools_list',
      { names }
    );

    const tasks = await mcp(CURSOR, 'tools/call', {
      name: 'list_tasks',
      arguments: { status: 'Ready' },
    });
    const taskPayload = parseToolPayload(tasks.data);
    assert(
      tasks.status === 200 && Array.isArray(taskPayload?.tasks) && taskPayload.tasks.length >= 1,
      'mcp.list_tasks',
      { n: taskPayload?.tasks?.length }
    );

    const [a, b] = await Promise.all([
      mcp(CURSOR, 'tools/call', { name: 'claim_task', arguments: { taskId: 'task_impl_claim' } }),
      mcp(CODEX, 'tools/call', { name: 'claim_task', arguments: { taskId: 'task_impl_claim' } }),
    ]);
    const pa = parseToolPayload(a.data);
    const pb = parseToolPayload(b.data);
    const oneWin =
      (pa?.ok === true && pb?.ok === false) || (pb?.ok === true && pa?.ok === false);
    assert(oneWin, 'mcp.claim_mutex', {
      aOk: pa?.ok,
      bOk: pb?.ok,
      aErr: pa?.error,
      bErr: pb?.error,
    });

    const gptClaim = await mcp(GPT, 'tools/call', {
      name: 'claim_task',
      arguments: { taskId: 'task_handoff_pack' },
    });
    const gptPayload = parseToolPayload(gptClaim.data);
    assert(
      gptClaim.status === 200 &&
        gptPayload?.error === 'forbidden_scope' &&
        gptClaim.data?.result?.isError === true,
      'mcp.gpt_readonly_no_claim',
      gptPayload
    );

    const gptList = await mcp(GPT, 'tools/call', {
      name: 'list_tasks',
      arguments: { status: 'Ready' },
    });
    const gptListPayload = parseToolPayload(gptList.data);
    assert(Array.isArray(gptListPayload?.tasks), 'mcp.gpt_can_list', {
      n: gptListPayload?.tasks?.length,
    });

    const revokedProbe = await mcp(CURSOR, 'tools/call', {
      name: 'get_task_context',
      arguments: { taskId: 'task_impl_claim', mode: 'brief' },
    });
    const ctx = parseToolPayload(revokedProbe.data);
    assert(!!ctx?.agentBrief || !!ctx?.task, 'mcp.get_task_context', {
      keys: ctx ? Object.keys(ctx) : null,
    });

    results.notes.push('MCP JSON mode over POST /mcp; Bearer scopes mirror REST.');
    results.notes.push('cursor-mcp.example.json uses placeholders only — never commit live tokens.');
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

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const summary = {
    ok: results.failed.length === 0,
    verifiedCount: results.verified.length,
    failedCount: results.failed.length,
    ...results,
    finishedAt: new Date().toISOString(),
  };
  writeFileSync(path.join(outDir, 'verify-mcp.json'), JSON.stringify(summary, null, 2));
  console.log(
    JSON.stringify({
      ok: summary.ok,
      verifiedCount: summary.verifiedCount,
      failedCount: summary.failedCount,
    })
  );
  if (!summary.ok) {
    console.error(JSON.stringify(summary.failed, null, 2));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
