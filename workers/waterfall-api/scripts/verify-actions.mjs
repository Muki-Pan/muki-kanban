#!/usr/bin/env node
/**
 * Stage B — Owner Action suggest + Owner read (local wrangler only).
 * Separates UX-path checks from tech negative cases in the JSON report.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8795;
const BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_01b_local';
const CODEX = 'wf_agent_codex_01b_local';
const GPT = 'wf_agent_gpt_readonly_01b_local';
const OWNER = 'wf_owner_dev_01b_local';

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
      {
        cwd: root,
        env: {
          ...process.env,
          WATERFALL_ENV: 'local',
          OWNER_DEV_TOKEN: OWNER,
        },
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

async function main() {
  // Ensure local Owner token is available even if .dev.vars missing.
  writeFileSync(
    path.join(root, '.dev.vars'),
    `WATERFALL_ENV=local\nOWNER_DEV_TOKEN=${OWNER}\nCLAIM_LEASE_SECONDS=3600\nAGENT_BRIEF_MAX_CHARS=1800\n`
  );

  await prepareDb();
  const server = await startDev();
  await new Promise((r) => setTimeout(r, 1500));

  try {
    const health = await api(CURSOR, 'GET', '/health');
    assert('tech', health.status === 200 && health.data.actionLoop === 'B', 'health.actionLoop_B', health.data);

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
        created.data.idempotent === false,
      'ux.1_submit_real_action',
      created
    );
    const actionId = created.data.action?.id;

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

    // --- Tech negatives ---
    const noScope = await api(GPT, 'POST', '/v1/actions', suggestBody);
    assert(
      'tech',
      noScope.status === 403 && noScope.data.error === 'forbidden_scope',
      'tech.missing_scope_403',
      noScope
    );

    const wrongProject = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      projectId: 'proj_other',
      suggestionKey: 'other-proj-key',
    });
    assert(
      'tech',
      wrongProject.status === 403 && wrongProject.data.error === 'project_not_authorized',
      'tech.wrong_project_403',
      wrongProject
    );

    const badPhase = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'bad-phase-key',
      phaseId: 'phase_not_real',
    });
    assert(
      'tech',
      badPhase.status === 400 && badPhase.data.error === 'phase_not_in_project',
      'tech.phase_cross_project_400',
      badPhase
    );

    const badTask = await api(CURSOR, 'POST', '/v1/actions', {
      ...suggestBody,
      suggestionKey: 'bad-task-key',
      sourceTaskId: 'task_does_not_exist',
    });
    assert(
      'tech',
      badTask.status === 400 && badTask.data.error === 'source_task_not_in_project',
      'tech.source_task_cross_project_400',
      badTask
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
    assert(
      'tech',
      agentPatch.status === 403,
      'tech.agent_patch_forbidden',
      agentPatch
    );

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

    // Codex (no actions:suggest) cannot suggest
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

    results.notes.push('Environment: local wrangler + local D1 only. No prod deploy.');
    results.notes.push('Pilot: agent_cursor has actions:suggest; agent_codex/agent_gpt do not.');
  } finally {
    killTree(server);
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const ok =
    results.ux.failed.length === 0 &&
    results.tech.failed.length === 0;
  const summary = {
    ok,
    stage: 'B',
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
    })
  );
  if (!ok) {
    console.error(JSON.stringify(summary, null, 2));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
