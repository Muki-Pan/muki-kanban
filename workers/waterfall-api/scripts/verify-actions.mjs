#!/usr/bin/env node
/**
 * Stage B — Owner Action suggest + Owner read (local wrangler only).
 * Uses an isolated temp persist dir + temp env-file. NEVER deletes the user's
 * `.wrangler/state` and NEVER overwrites project `.dev.vars`.
 *
 * Separates UX-path checks from tech negative cases in the JSON report.
 * GitHub/Pages CI green ≠ this backend acceptance suite.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELD_LIMITS, isAllowedResumeUrl } from '../src/actions.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8795;
const BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_01b_local';
const CODEX = 'wf_agent_codex_01b_local';
const GPT = 'wf_agent_gpt_readonly_01b_local';
const OWNER = 'wf_owner_dev_01b_local';

const USER_WRANGLER_STATE = path.join(root, '.wrangler', 'state');
const USER_DEV_VARS = path.join(root, '.dev.vars');
const userDevVarsSnapshot = existsSync(USER_DEV_VARS) ? readFileSync(USER_DEV_VARS) : null;
const userStateExisted = existsSync(USER_WRANGLER_STATE);

const persistDir = mkdtempSync(path.join(os.tmpdir(), 'wf-actions-persist-'));
const envFile = path.join(persistDir, 'verify-actions.env');
writeFileSync(
  envFile,
  [
    'WATERFALL_ENV=local',
    `OWNER_DEV_TOKEN=${OWNER}`,
    'CLAIM_LEASE_SECONDS=3600',
    'AGENT_BRIEF_MAX_CHARS=1800',
    '',
  ].join('\n')
);

const results = {
  ux: { verified: [], failed: [] },
  tech: { verified: [], failed: [] },
  notes: [],
};

function assert(bucket, cond, name, detail) {
  const b = results[bucket];
  if (cond) b.verified.push({ name, detail });
  else b.failed.push({ name, detail });
}

async function api(token, method, p, body) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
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

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: root,
      env: { ...process.env, ...opts.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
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

function wranglerPersistArgs(extra) {
  return [...extra, '--local', '--persist-to', persistDir, '--env-file', envFile, '-y'];
}

async function prepareDb() {
  await run('npx', wranglerPersistArgs(['wrangler', 'd1', 'migrations', 'apply', 'waterfall-v3-preview']));
  await run(
    'npx',
    wranglerPersistArgs([
      'wrangler',
      'd1',
      'execute',
      'waterfall-v3-preview',
      '--file=./seeds/seed.sql',
    ])
  );
  await run(
    'npx',
    wranglerPersistArgs([
      'wrangler',
      'd1',
      'execute',
      'waterfall-v3-preview',
      '--file=./seeds/seed.local-credentials.sql',
    ])
  );
  await run(
    'npx',
    wranglerPersistArgs([
      'wrangler',
      'd1',
      'execute',
      'waterfall-v3-preview',
      '--file=./seeds/seed.actions-fixture.sql',
    ])
  );
}

function startDev() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'npx',
      [
        'wrangler',
        'dev',
        '--local',
        '--ip',
        '127.0.0.1',
        '--port',
        String(PORT),
        '--persist-to',
        persistDir,
        '--env-file',
        envFile,
        '--var',
        'WATERFALL_ENV:local',
        '--var',
        `OWNER_DEV_TOKEN:${OWNER}`,
      ],
      {
        cwd: root,
        env: { ...process.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      }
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

function killTree(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

function assertIsolationPreserved() {
  const devVarsUntouched =
    userDevVarsSnapshot === null
      ? !existsSync(USER_DEV_VARS)
      : existsSync(USER_DEV_VARS) &&
        Buffer.compare(userDevVarsSnapshot, readFileSync(USER_DEV_VARS)) === 0;
  assert('tech', devVarsUntouched, 'tech.verify_isolation_dev_vars', {
    existedBefore: userDevVarsSnapshot != null,
    existsAfter: existsSync(USER_DEV_VARS),
  });
  // Script never calls rmSync on user .wrangler/state; state lives under persistDir only.
  assert(
    'tech',
    persistDir.startsWith(os.tmpdir()) && persistDir.includes('wf-actions-persist-'),
    'tech.verify_isolation_persist_to_temp',
    { persistDir, userStateExisted, note: 'no rmSync of user .wrangler/state; --persist-to temp only' }
  );
}

async function main() {
  let server = null;
  try {
    await prepareDb();
    server = await startDev();
    await new Promise((r) => setTimeout(r, 1500));

    const health = await api(CURSOR, 'GET', '/health');
    assert('tech', health.status === 200 && health.data.actionLoop === 'B', 'health.actionLoop_B', health.data);

    // Pure unit checks for Resume URL hardening (no network).
    assert('tech', isAllowedResumeUrl(null) && isAllowedResumeUrl(''), 'tech.resume_null_ok');
    assert(
      'tech',
      isAllowedResumeUrl('https://example.com/path') === true,
      'tech.resume_https_ok'
    );
    assert(
      'tech',
      isAllowedResumeUrl('javascript:alert(1)') === false,
      'tech.resume_js_scheme_rejected'
    );
    assert(
      'tech',
      isAllowedResumeUrl('https://user:pass@example.com/x') === false,
      'tech.resume_embedded_credentials_rejected'
    );
    assert(
      'tech',
      isAllowedResumeUrl(`https://example.com/${'a'.repeat(FIELD_LIMITS.resumeUrl)}`) === false,
      'tech.resume_too_long_rejected'
    );
    assert(
      'tech',
      isAllowedResumeUrl('https://example.com/a<script>') === false,
      'tech.resume_special_chars_rejected'
    );

    const suggestBody = {
      projectId: 'proj_waterfall_v3',
      title: '确认 Dashboard 信息架构',
      reason: '后端核心联动已验证，可以推进产品设计。',
      suggestedPriority: 'high',
      resumeUrl: null,
      phaseId: 'phase_01b',
      sourceTaskId: null,
      suggestionKey: 'waterfall-ia-v1',
    };

    // --- UX path (product acceptance) ---
    const created = await api(CURSOR, 'POST', '/v1/actions', suggestBody);
    assert(
      'ux',
      created.status === 200 &&
        created.data.action?.bucket === 'inbox' &&
        created.data.action?.title === suggestBody.title &&
        created.data.action?.agent?.name === 'Cursor Worker' &&
        created.data.action?.agent?.id === 'agent_cursor' &&
        created.data.idempotent === false,
      'ux.1_submit_real_action',
      created
    );
    const actionId = created.data.action?.id;
    const firstOrder = created.data.action?.userOrder;

    const ownerRead = await api(OWNER, 'GET', '/owner/api/actions');
    const seen = (ownerRead.data.actions || []).find((a) => a.id === actionId);
    assert(
      'ux',
      ownerRead.status === 200 &&
        seen &&
        seen.title === suggestBody.title &&
        seen.reason === suggestBody.reason &&
        seen.suggestedPriority === 'high' &&
        seen.bucket === 'inbox' &&
        seen.agent?.name === 'Cursor Worker',
      'ux.2_owner_readonly_sees_action',
      { status: ownerRead.status, seen, n: ownerRead.data.actions?.length }
    );

    const dup = await api(CURSOR, 'POST', '/v1/actions', suggestBody);
    const ownerAgain = await api(OWNER, 'GET', '/owner/api/dashboard');
    const sameKey = (ownerAgain.data.actions || []).filter((a) => a.suggestionKey === 'waterfall-ia-v1');
    assert(
      'ux',
      dup.status === 200 &&
        dup.data.idempotent === true &&
        dup.data.action?.id === actionId &&
        sameKey.length === 1,
      'ux.3_duplicate_key_no_second_row',
      { dupId: dup.data.action?.id, count: sameKey.length, idempotent: dup.data.idempotent }
    );

    // --- Tech: scope / pilot boundary ---
    const noScope = await api(GPT, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'gpt-should-fail',
    });
    assert(
      'tech',
      noScope.status === 403 && noScope.data.error === 'forbidden_scope',
      'tech.missing_scope_403',
      noScope
    );

    const codexSuggest = await api(CODEX, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'codex-should-fail',
    });
    assert(
      'tech',
      codexSuggest.status === 403 && codexSuggest.data.error === 'forbidden_scope',
      'tech.codex_no_suggest_scope',
      codexSuggest
    );

    const ownerSuggest = await api(OWNER, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'owner-should-fail',
    });
    assert(
      'tech',
      ownerSuggest.status === 403 && ownerSuggest.data.error === 'agent_only',
      'tech.owner_cannot_suggest_agent_only',
      ownerSuggest
    );

    const wrongProject = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      projectId: 'proj_other',
      suggestionKey: 'other-proj-key',
      phaseId: 'phase_other',
    });
    assert(
      'tech',
      wrongProject.status === 403 && wrongProject.data.error === 'project_not_authorized',
      'tech.pilot_project_boundary_403',
      wrongProject
    );

    // Real cross-project associations (fixture proj_other exists in DB).
    const crossPhase = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'cross-phase-key',
      phaseId: 'phase_other',
    });
    assert(
      'tech',
      crossPhase.status === 400 && crossPhase.data.error === 'phase_not_in_project',
      'tech.real_cross_project_phase_400',
      crossPhase
    );

    const crossTask = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'cross-task-key',
      sourceTaskId: 'task_other_proj',
    });
    assert(
      'tech',
      crossTask.status === 400 && crossTask.data.error === 'source_task_not_in_project',
      'tech.real_cross_project_task_400',
      crossTask
    );

    // Forged Agent identity in body must be ignored.
    const forged = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'forged-identity-key',
      title: 'Forged identity must not stick',
      agentId: 'agent_gpt',
      agentCredentialId: 'agent_gpt',
      agentLabel: 'Impostor GPT',
      agentName: 'Impostor GPT',
      agentPlatform: 'chatgpt',
    });
    assert(
      'tech',
      forged.status === 200 &&
        forged.data.action?.agent?.id === 'agent_cursor' &&
        forged.data.action?.agent?.name === 'Cursor Worker' &&
        forged.data.action?.agent?.platform === 'cursor',
      'tech.forged_agent_identity_ignored',
      forged.data.action?.agent
    );

    const badUrl = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'bad-url-key',
      resumeUrl: 'javascript:alert(1)',
    });
    assert(
      'tech',
      badUrl.status === 400 && badUrl.data.error === 'invalid_resume_url',
      'tech.illegal_resume_scheme_400',
      badUrl
    );

    const badCredUrl = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'bad-cred-url',
      resumeUrl: 'https://user:secret@example.com/resume',
    });
    assert(
      'tech',
      badCredUrl.status === 400 && badCredUrl.data.error === 'invalid_resume_url',
      'tech.resume_embedded_credentials_api_400',
      badCredUrl
    );

    const tooLong = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'too-long-title',
      title: 'x'.repeat(201),
    });
    assert(
      'tech',
      tooLong.status === 400 && tooLong.data.error === 'title_too_long',
      'tech.title_too_long_400',
      tooLong
    );

    const noKey = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: '',
    });
    assert(
      'tech',
      noKey.status === 400 && noKey.data.error === 'suggestionKey_required',
      'tech.suggestionKey_required_400',
      noKey
    );

    const agentPatch = await api(CURSOR, 'PATCH', `/v1/actions/${actionId}`, { bucket: 'focus' });
    assert('tech', agentPatch.status === 403, 'tech.agent_patch_forbidden', agentPatch);

    const agentOwnerGet = await api(CURSOR, 'GET', '/owner/api/actions');
    assert(
      'tech',
      agentOwnerGet.status === 403 && agentOwnerGet.data.error === 'owner_only',
      'tech.agent_cannot_owner_read',
      agentOwnerGet
    );

    // Concurrent duplicate inserts → one row
    const key = 'concurrent-suggest-key';
    const body = { ...suggestBody, suggestionKey: key, title: 'Concurrent idempotency' };
    const [c1, c2] = await Promise.all([
      api(CURSOR, 'POST', '/v1/actions', body),
      api(CURSOR, 'POST', '/v1/actions', body),
    ]);
    const after = await api(OWNER, 'GET', '/owner/api/actions');
    const concurrentRows = (after.data.actions || []).filter((a) => a.suggestionKey === key);
    const ids = [c1.data.action?.id, c2.data.action?.id].filter(Boolean);
    assert(
      'tech',
      c1.status === 200 &&
        c2.status === 200 &&
        concurrentRows.length === 1 &&
        ids.every((id) => id === concurrentRows[0].id),
      'tech.concurrent_unique_one_row',
      { statuses: [c1.status, c2.status], ids, count: concurrentRows.length }
    );

    // Global Inbox user_order append: next suggestion order > previous (stable across projects).
    const second = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'global-order-second',
      title: 'Second inbox append',
    });
    assert(
      'tech',
      second.status === 200 &&
        typeof firstOrder === 'number' &&
        second.data.action?.userOrder > firstOrder,
      'tech.global_inbox_user_order_append',
      { firstOrder, secondOrder: second.data.action?.userOrder }
    );

    // --- MCP suggest_owner_action ---
    const mcpOk = await mcp(CURSOR, 'tools/call', {
      name: 'suggest_owner_action',
      arguments: {
        projectId: 'proj_waterfall_v3',
        title: 'MCP suggest real call',
        reason: 'verify MCP mirror',
        suggestedPriority: 'medium',
        suggestionKey: 'mcp-suggest-v1',
        phaseId: 'phase_01b',
      },
    });
    const mcpPayload = parseToolPayload(mcpOk.data);
    assert(
      'tech',
      mcpOk.status === 200 &&
        mcpPayload?.ok === true &&
        mcpPayload?.action?.bucket === 'inbox' &&
        mcpPayload?.idempotent === false,
      'tech.mcp_suggest_owner_action_ok',
      mcpPayload
    );

    const mcpDup = await mcp(CURSOR, 'tools/call', {
      name: 'suggest_owner_action',
      arguments: {
        projectId: 'proj_waterfall_v3',
        title: 'MCP suggest real call',
        reason: 'verify MCP mirror',
        suggestedPriority: 'medium',
        suggestionKey: 'mcp-suggest-v1',
      },
    });
    const mcpDupPayload = parseToolPayload(mcpDup.data);
    assert(
      'tech',
      mcpDup.status === 200 &&
        mcpDupPayload?.ok === true &&
        mcpDupPayload?.idempotent === true &&
        mcpDupPayload?.action?.id === mcpPayload?.action?.id,
      'tech.mcp_suggest_duplicate_idempotent',
      mcpDupPayload
    );

    const mcpDenied = await mcp(GPT, 'tools/call', {
      name: 'suggest_owner_action',
      arguments: {
        projectId: 'proj_waterfall_v3',
        title: 'should fail',
        suggestedPriority: 'low',
        suggestionKey: 'mcp-gpt-denied',
      },
    });
    const mcpDeniedPayload = parseToolPayload(mcpDenied.data);
    assert(
      'tech',
      mcpDenied.status === 200 &&
        mcpDenied.data?.result?.isError === true &&
        mcpDeniedPayload?.error === 'forbidden_scope',
      'tech.mcp_suggest_no_permission',
      mcpDeniedPayload
    );

    assertIsolationPreserved();

    results.notes.push('Environment: isolated temp --persist-to + --env-file; no prod deploy.');
    results.notes.push('Pilot: agent_cursor has actions:suggest; agent_codex/agent_gpt do not; Owner cannot suggest.');
    results.notes.push(
      'CI note: Cloudflare/GitHub Pages CI green is NOT Stage B Action backend acceptance; use verify:actions.'
    );
    results.notes.push(
      'user_order: new Inbox suggestions append using global MAX(user_order) for bucket=inbox (multi-project safe).'
    );
    results.notes.push(
      'Stage C must-verify: Dashboard must escape/safe-render untrusted title/reason/resumeUrl (not implemented in B).'
    );
  } finally {
    if (server) killTree(server);
    try {
      rmSync(persistDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const ok = results.ux.failed.length === 0 && results.tech.failed.length === 0;
  const summary = {
    ok,
    stage: 'B',
    isolation: {
      persistDirWasTemp: persistDir.includes('wf-actions-persist-'),
      wroteUserDevVars: false,
      deletedUserWranglerState: false,
    },
    ciDistinction: {
      pagesOrGithubCi: 'Not equivalent to Action backend acceptance',
      backendAcceptance: 'npm run verify:actions (this report)',
    },
    ux: {
      verifiedCount: results.ux.verified.length,
      failedCount: results.ux.failed.length,
      ...results.ux,
    },
    tech: {
      verifiedCount: results.tech.verified.length,
      failedCount: results.tech.failed.length,
      ...results.tech,
    },
    notes: results.notes,
    finishedAt: new Date().toISOString(),
  };
  writeFileSync(path.join(outDir, 'verify-actions.json'), JSON.stringify(summary, null, 2));
  console.log(
    JSON.stringify({
      ok: summary.ok,
      uxVerified: summary.ux.verifiedCount,
      uxFailed: summary.ux.failedCount,
      techVerified: summary.tech.verifiedCount,
      techFailed: summary.tech.failedCount,
      persistDir,
    })
  );
  if (!ok) {
    console.error(JSON.stringify(summary, null, 2));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  try {
    rmSync(persistDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(1);
});
