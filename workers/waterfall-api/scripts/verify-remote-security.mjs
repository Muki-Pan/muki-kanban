#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.WATERFALL_PREVIEW_URL || 'https://waterfall-v3-preview.ezelxixineight.workers.dev';
const FIXTURES = [
  'wf_agent_cursor_01b_local',
  'wf_agent_codex_01b_local',
  'wf_agent_gpt_readonly_01b_local',
];

const results = { verified: [], failed: [], notes: [] };
function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
}

async function api(token, method, p, extraHeaders = {}) {
  const headers = { ...extraHeaders, Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${p}`, { method, headers });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  const health = await api(null, 'GET', '/health');
  assert(health.status === 200 && health.data.sot === 'd1', 'remote.health', health.data);

  // Fixture tokens from repo must not work on remote
  for (const t of FIXTURES) {
    const r = await api(t, 'GET', '/v1/me');
    assert(
      r.status === 401 && (r.data.error === 'unauthorized' || r.data.error === 'credential_revoked'),
      `remote.fixture_rejected.${t.slice(0, 24)}`,
      r
    );
  }

  // Invalid Access JWT must not grant owner (Access may be unset → ignore header, still 401 without bearer)
  const junkAccess = await api(null, 'GET', '/v1/me', {
    'Cf-Access-Jwt-Assertion': 'aaa.bbb.ccc',
  });
  assert(junkAccess.status === 401, 'remote.junk_access_no_owner', junkAccess);

  // Live tokens (gitignored) if present
  const tokenPath = path.join(root, 'results', 'remote-agent-tokens.json');
  if (!existsSync(tokenPath)) {
    results.notes.push('remote-agent-tokens.json missing; skip live token path checks');
  } else {
    const live = JSON.parse(readFileSync(tokenPath, 'utf8'));
    const gpt = live.agents.find((a) => a.id === 'agent_gpt_live');
    const cursor = live.agents.find((a) => a.id === 'agent_cursor_live');
    const gptMe = await api(gpt.token, 'GET', '/v1/me');
    assert(gptMe.status === 200 && gptMe.data.actor?.id === 'agent_gpt_live', 'remote.live_gpt_auth', gptMe.data);
    const gptClaim = await api(gpt.token, 'POST', '/v1/tasks/task_impl_claim/claim');
    assert(gptClaim.status === 403, 'remote.live_gpt_readonly', gptClaim.data);
    const list = await api(gpt.token, 'GET', '/v1/tasks');
    assert(list.status === 200, 'remote.live_gpt_list', { n: list.data.tasks?.length });

    // Agent path works without Access header
    const cursorMe = await api(cursor.token, 'GET', '/v1/me');
    assert(cursorMe.status === 200 && cursorMe.data.actor?.kind === 'agent', 'remote.agent_without_access', cursorMe.data);

    // Junk Access header must not block valid Agent Bearer
    const both = await api(cursor.token, 'GET', '/v1/me', {
      'Cf-Access-Jwt-Assertion': 'not.a.jwt',
    });
    assert(both.status === 200 && both.data.actor?.id === 'agent_cursor_live', 'remote.access_junk_does_not_block_agent', both.data);
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const summary = {
    ok: results.failed.length === 0,
    base: BASE,
    verifiedCount: results.verified.length,
    failedCount: results.failed.length,
    ...results,
    finishedAt: new Date().toISOString(),
  };
  writeFileSync(path.join(outDir, 'verify-remote-security.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ok: summary.ok, verifiedCount: summary.verifiedCount, failedCount: summary.failedCount }, null, 2));
  if (!summary.ok) {
    console.error(JSON.stringify(summary.failed, null, 2));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
