#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_01b_local';
const CODEX = 'wf_agent_codex_01b_local';
const GPT = 'wf_agent_gpt_readonly_01b_local';
const OWNER = 'wf_owner_dev_01b_local';

const results = { verified: [], failed: [], notes: [] };

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
}

async function api(token, method, p, body, opts = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (opts.ownerCsrf) headers['X-Waterfall-Owner'] = '1';
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const CRED = '/owner/api/credentials';
function ownerApi(method, p, body) {
  return api(OWNER, method, p, body, { ownerCsrf: method !== 'GET' });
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

async function expireClaimViaD1(taskId) {
  const past = new Date(Date.now() - 60_000).toISOString();
  await run('npx', [
    'wrangler',
    'd1',
    'execute',
    'waterfall-v3-preview',
    '--local',
    '-y',
    '--command',
    `UPDATE tasks SET claim_expires_at = '${past}' WHERE id = '${taskId}';`,
  ]);
}

async function main() {
  await prepareDb();
  const server = await startDev();
  // give binding a moment
  await new Promise((r) => setTimeout(r, 1500));

  try {
    const health = await api(CURSOR, 'GET', '/health');
    assert(health.status === 200 && health.data.sot === 'd1', 'health.d1', health.data);

    const me = await api(CURSOR, 'GET', '/v1/me');
    assert(me.data.actor?.id === 'agent_cursor', 'auth.agent', me.data);

    // Concurrent claim
    const [a, b] = await Promise.all([
      api(CURSOR, 'POST', '/v1/tasks/task_impl_claim/claim'),
      api(CODEX, 'POST', '/v1/tasks/task_impl_claim/claim'),
    ]);
    const statuses = [a.status, b.status].sort().join(',');
    assert(
      (a.status === 200 && b.status === 409) || (b.status === 200 && a.status === 409),
      'claim.concurrent_one_winner',
      { statuses, a: a.data, b: b.data }
    );
    const holder = a.status === 200 ? a.data.task.claimHolder : b.data.task.claimHolder;
    const winnerToken = holder === 'agent_cursor' ? CURSOR : CODEX;
    const loserToken = holder === 'agent_cursor' ? CODEX : CURSOR;

    // Strict claim holder: loser cannot update
    const bypass = await api(loserToken, 'PATCH', '/v1/tasks/task_impl_claim', { body: 'hack' });
    assert(bypass.status === 403 && bypass.data.error === 'not_claim_holder', 'update.strict_holder', bypass.data);

    // Evidence + handoff
    const ev = await api(winnerToken, 'POST', '/v1/tasks/task_impl_claim/evidence', {
      kind: 'test',
      summary: 'concurrent claim verified on local D1',
    });
    assert(ev.status === 200, 'evidence.write', ev.data);

    const hd = await api(winnerToken, 'POST', '/v1/tasks/task_impl_claim/handoff', {
      toActor: holder === 'agent_cursor' ? 'agent_codex' : 'agent_cursor',
      context: { done: ['claimed atomically'], next: ['lease test'], risks: [] },
    });
    assert(hd.status === 200 && hd.data.task.claimHolder === null, 'handoff.release', hd.data);

    const brief = await api(loserToken, 'GET', '/v1/tasks/task_impl_claim/context?mode=brief');
    assert(
      brief.status === 200 &&
        Array.isArray(brief.data.agentBrief?.requirements) &&
        brief.data.agentBrief.requirements.length > 0 &&
        JSON.stringify(brief.data.agentBrief).length <= 1800,
      'brief.requirements_and_budget',
      {
        len: JSON.stringify(brief.data.agentBrief || {}).length,
        requirements: brief.data.agentBrief?.requirements,
      }
    );

    // Persistence: re-read task after handoff still has evidence via context
    const brief2 = await api(CURSOR, 'GET', '/v1/tasks/task_impl_claim/context?mode=brief');
    assert(
      brief2.data.agentBrief?.evidenceSummaries?.length >= 1,
      'persistence.evidence_in_d1',
      brief2.data.agentBrief?.evidenceSummaries
    );

    // GPT read-only
    const gptClaim = await api(GPT, 'POST', '/v1/tasks/task_handoff_pack/claim');
    assert(gptClaim.status === 403, 'gpt.readonly_no_claim', gptClaim.data);
    const gptRead = await api(GPT, 'GET', '/v1/tasks?status=Ready');
    assert(gptRead.status === 200, 'gpt.readonly_list', { n: gptRead.data.tasks?.length });

    // Approval lock: claim risky after unblocking path — first request approval without claim is allowed
    const req = await api(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/approvals', {
      note: 'need human',
    });
    assert(req.status === 200 && req.data.approval?.status === 'pending', 'approval.request', req.data);

    // Cannot claim while blocked
    const claimBlocked = await api(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/claim');
    assert(claimBlocked.status === 409 && claimBlocked.data.error === 'task_blocked', 'approval.blocks_claim', claimBlocked.data);

    // Claim another task then try to show update lock on risky via... need claim on risky first.
    // Instead: after owner approves we claim; for lock on update, claim handoff task and request approval there.
    await api(CURSOR, 'POST', '/v1/tasks/task_handoff_pack/claim');
    const req2 = await api(CURSOR, 'POST', '/v1/tasks/task_handoff_pack/approvals', { note: 'lock test' });
    assert(req2.status === 200, 'approval.lock_setup', req2.data);
    const lockedUpdate = await api(CURSOR, 'PATCH', '/v1/tasks/task_handoff_pack', { status: 'Done' });
    assert(
      lockedUpdate.status === 403 && lockedUpdate.data.error === 'approval_lock_active',
      'approval.lock_blocks_update',
      lockedUpdate.data
    );

    const agentApprove = await api(CURSOR, 'POST', `/v1/approvals/${req.data.approval.id}/approve`, {});
    assert(agentApprove.status === 403 && agentApprove.data.error === 'agent_cannot_approve', 'approval.agent_forbidden', agentApprove.data);

    const ownerApprove = await api(OWNER, 'POST', `/v1/approvals/${req.data.approval.id}/approve`, {
      note: 'ok',
    });
    assert(ownerApprove.status === 200 && ownerApprove.data.approval.status === 'approved', 'approval.owner_ok', ownerApprove.data);

    // Lease recovery
    const leaseClaim = await api(CURSOR, 'POST', '/v1/tasks/task_lease_recovery/claim');
    assert(leaseClaim.status === 200, 'lease.claim', leaseClaim.data);
    await expireClaimViaD1('task_lease_recovery');
    // wrangler may need a beat for local sqlite visibility in worker — small wait
    await new Promise((r) => setTimeout(r, 500));
    const reclaim = await api(CODEX, 'POST', '/v1/tasks/task_lease_recovery/claim');
    assert(
      reclaim.status === 200 && reclaim.data.task.claimHolder === 'agent_codex',
      'lease.expired_reclaim',
      reclaim.data
    );

    const renew = await api(CODEX, 'POST', '/v1/tasks/task_lease_recovery/claim/renew');
    assert(renew.status === 200 && renew.data.task.claimExpiresAt, 'lease.renew', renew.data);

    // Credential revoke (existing fixture) via Access-aligned owner API
    const rev = await ownerApi('POST', `${CRED}/agent_gpt/revoke`);
    assert(rev.status === 200, 'credential.revoke', rev.data);
    const gptAfter = await api(GPT, 'GET', '/v1/me');
    assert(gptAfter.status === 401 && gptAfter.data.error === 'credential_revoked', 'credential.revoked_denied', gptAfter.data);

    // Phase 02A credential management under /owner/api
    const legacy = await api(OWNER, 'GET', '/v1/credentials');
    assert(legacy.status === 410 && legacy.data.error === 'moved', 'cred02a.legacy_v1_gone', legacy.data);

    const unauthList = await api('invalid', 'GET', CRED);
    assert(unauthList.status === 401, 'cred02a.unauth_list', { status: unauthList.status });

    const agentList = await api(CURSOR, 'GET', CRED);
    assert(agentList.status === 403 && agentList.data.error === 'owner_only', 'cred02a.agent_cannot_list', agentList.data);

    const noCsrf = await api(OWNER, 'POST', CRED, { name: 'Evil', template: 'executor' });
    assert(noCsrf.status === 403 && noCsrf.data.error === 'csrf_header_required', 'cred02a.csrf_required', noCsrf.data);

    const agentMint = await api(
      CURSOR,
      'POST',
      CRED,
      { name: 'Evil', template: 'executor' },
      { ownerCsrf: true }
    );
    assert(agentMint.status === 403 && agentMint.data.error === 'owner_only', 'cred02a.agent_cannot_mint', agentMint.data);

    const badScope = await ownerApi('POST', CRED, {
      name: 'Bad',
      scopes: ['planning:write'],
    });
    assert(
      badScope.status === 400 && badScope.data.error === 'reserved_scopes_forbidden',
      'cred02a.reject_reserved',
      { error: badScope.data.error, reserved: badScope.data.reserved }
    );

    const readonlyWrite = await ownerApi('POST', CRED, {
      name: 'Bad RO',
      template: 'readonly',
      scopes: ['tasks:read', 'tasks:claim'],
    });
    assert(
      readonlyWrite.status === 400 &&
        (readonlyWrite.data.error === 'template_scope_mismatch' ||
          readonlyWrite.data.error === 'readonly_cannot_include_write_scopes'),
      'cred02a.readonly_no_write',
      { error: readonlyWrite.data.error }
    );

    const minted = await ownerApi('POST', CRED, {
      id: 'agent_verify_02a',
      name: 'Verify Executor 02A',
      template: 'executor',
    });
    const mintToken = minted.data?.token;
    assert(
      minted.status === 200 &&
        !!mintToken &&
        minted.data.credential?.id === 'agent_verify_02a' &&
        minted.data.credential?.status === 'active' &&
        !('token_hash' in (minted.data.credential || {})),
      'cred02a.mint_once',
      {
        status: minted.status,
        id: minted.data?.credential?.id,
        hasToken: !!mintToken,
        scopes: minted.data?.credential?.scopes,
      }
    );

    const listed = await ownerApi('GET', CRED);
    const listedRow = (listed.data.credentials || []).find((c) => c.id === 'agent_verify_02a');
    assert(
      listed.status === 200 &&
        listedRow &&
        !('token' in listedRow) &&
        !('token_hash' in listedRow) &&
        listedRow.status === 'active',
      'cred02a.list_metadata_only',
      { keys: listedRow ? Object.keys(listedRow) : null, status: listedRow?.status }
    );

    const meNew = await api(mintToken, 'GET', '/v1/me');
    assert(meNew.status === 200 && meNew.data.actor?.id === 'agent_verify_02a', 'cred02a.new_token_auth', {
      id: meNew.data?.actor?.id,
    });

    const rotated = await ownerApi('POST', `${CRED}/agent_verify_02a/rotate`, {});
    const rotToken = rotated.data?.token;
    assert(
      rotated.status === 200 && !!rotToken && rotToken !== mintToken,
      'cred02a.rotate_same_id',
      { hasToken: !!rotToken, sameId: rotated.data?.credential?.id === 'agent_verify_02a' }
    );

    const oldDenied = await api(mintToken, 'GET', '/v1/me');
    assert(oldDenied.status === 401, 'cred02a.old_token_dead', {
      status: oldDenied.status,
      error: oldDenied.data?.error,
    });

    const meRot = await api(rotToken, 'GET', '/v1/me');
    assert(meRot.status === 200 && meRot.data.actor?.id === 'agent_verify_02a', 'cred02a.rotated_token_auth', {
      id: meRot.data?.actor?.id,
    });

    const gptMint = await ownerApi('POST', CRED, {
      id: 'agent_gpt_verify_02a',
      name: 'Verify GPT RO 02A',
      template: 'readonly',
    });
    const gptTok = gptMint.data?.token;
    assert(gptMint.status === 200 && !!gptTok, 'cred02a.mint_readonly', { hasToken: !!gptTok });
    const gptMe = await api(gptTok, 'GET', '/v1/me');
    assert(gptMe.status === 200 && gptMe.data.actor?.id === 'agent_gpt_verify_02a', 'cred02a.readonly_me', {
      scopes: gptMe.data?.actor?.scopes,
    });
    const gptClaim2 = await api(gptTok, 'POST', '/v1/tasks/task_lease_recovery/claim');
    assert(gptClaim2.status === 403, 'cred02a.readonly_no_claim', { error: gptClaim2.data?.error });

    // D-4: revoke then mint successor (do not reuse revoked id)
    const rev2 = await ownerApi('POST', `${CRED}/agent_verify_02a/revoke`);
    assert(rev2.status === 200, 'cred02a.revoke_minted', { id: rev2.data?.id });
    const afterRev = await api(rotToken, 'GET', '/v1/me');
    assert(afterRev.status === 401, 'cred02a.revoked_rotated_dead', { error: afterRev.data?.error });

    const reuseRetired = await ownerApi('POST', CRED, {
      id: 'agent_verify_02a',
      name: 'Reuse',
      template: 'executor',
    });
    assert(
      reuseRetired.status === 409 && reuseRetired.data.error === 'id_retired_use_new_id',
      'cred02a.no_reuse_revoked_id',
      { error: reuseRetired.data.error }
    );

    const successor = await ownerApi('POST', CRED, {
      id: 'agent_verify_02a_v2',
      name: 'Successor',
      template: 'executor',
    });
    assert(
      successor.status === 200 && successor.data.credential?.id === 'agent_verify_02a_v2',
      'cred02a.mint_successor',
      { id: successor.data?.credential?.id, hasToken: !!successor.data?.token }
    );

    const listAfter = await ownerApi('GET', CRED);
    const retiredRow = (listAfter.data.credentials || []).find((c) => c.id === 'agent_verify_02a');
    assert(
      retiredRow?.status === 'revoked',
      'cred02a.audit_revoked_row_kept',
      { status: retiredRow?.status }
    );

    const ownerPage = await fetch(`${BASE}/owner`);
    const ownerHtml = await ownerPage.text();
    assert(
      ownerPage.status === 200 &&
        ownerHtml.includes('/owner/api/credentials') &&
        ownerHtml.includes('/owner/api/approvals/pending') &&
        ownerHtml.includes('签发') &&
        ownerHtml.includes('/owner/api/me'),
      'cred02a.owner_console_html',
      { status: ownerPage.status, len: ownerHtml.length }
    );

    const ownerMe = await ownerApi('GET', '/owner/api/me');
    assert(
      ownerMe.status === 200 &&
        ownerMe.data.actor?.kind === 'owner' &&
        ownerMe.data.actor?.auth === 'owner_dev_token',
      'cred02a.owner_api_me',
      { auth: ownerMe.data?.actor?.auth }
    );

    const agentOwnerMe = await api(CURSOR, 'GET', '/owner/api/me');
    assert(agentOwnerMe.status === 403, 'cred02a.agent_denied_owner_me', {
      status: agentOwnerMe.status,
      error: agentOwnerMe.data?.error,
    });

    const goneBatch = await ownerApi('POST', `${CRED}/reissue-lost`, { specs: [] });
    assert(goneBatch.status === 404 || goneBatch.status === 410, 'cred02a.reissue_lost_removed', {
      status: goneBatch.status,
    });

    results.notes.push('Local D1 via wrangler --local only; remote deploy requires Cloudflare auth + Access Owner.');
    results.notes.push('Phase 02A: /owner/api credentials + CSRF + D-4 successor ids; results omit plaintext tokens.');
    results.notes.push('When ACCESS_* set, credential APIs require actor.auth === cloudflare_access (not owner_dev_token).');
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
  const outPath = path.join(outDir, 'verify-local.json');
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
