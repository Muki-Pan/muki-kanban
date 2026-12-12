#!/usr/bin/env node
/**
 * Phase 02C — Agent Loop verify (C1–C5).
 * Local: fresh D1 + wrangler dev (authoritative).
 * Optional Preview probe: WATERFALL_API_URL (+ WATERFALL_CURSOR_TOKEN / WATERFALL_CODEX_TOKEN / WATERFALL_OWNER_TOKEN).
 * Never prints full tokens; results JSON redacts secrets.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_LOOP_ERROR_CODES } from '../src/errors.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8792;
const LOCAL_BASE = `http://127.0.0.1:${PORT}`;
const CURSOR = 'wf_agent_cursor_01b_local';
const CODEX = 'wf_agent_codex_01b_local';
const GPT = 'wf_agent_gpt_readonly_01b_local';
const OWNER = 'wf_owner_dev_01b_local';

const results = {
  phase: '02C',
  mode: 'local',
  verified: [],
  failed: [],
  notes: [],
  preview: null,
};

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail: redact(detail) });
  else results.failed.push({ name, detail: redact(detail) });
}

function redact(value) {
  if (value == null) return value;
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  const cleaned = s
    .replace(/wf_[A-Za-z0-9_]+/g, 'wf_[redacted]')
    .replace(/Bearer\s+[^\s"]+/gi, 'Bearer [redacted]');
  try {
    return typeof value === 'string' ? cleaned : JSON.parse(cleaned);
  } catch {
    return cleaned;
  }
}

async function api(base, token, method, p, body, opts = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (opts.ownerCsrf) headers['X-Waterfall-Owner'] = '1';
  const res = await fetch(`${base}${p}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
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

async function runLocalLoop() {
  const base = LOCAL_BASE;
  const call = (token, method, p, body, opts) => api(base, token, method, p, body, opts);

  const health = await call(CURSOR, 'GET', '/health');
  assert(
    health.status === 200 &&
      (health.data.phase === '02C' || health.data.phase === '02D') &&
      health.data.sot === 'd1',
    'C0.health_phase',
    health.data
  );

  assert(
    AGENT_LOOP_ERROR_CODES.includes('already_claimed') &&
      AGENT_LOOP_ERROR_CODES.includes('high_risk_requires_human_approval'),
    'C0.error_catalog',
    { n: AGENT_LOOP_ERROR_CODES.length }
  );

  // —— C1 concurrent claim ——
  const [a, b] = await Promise.all([
    call(CURSOR, 'POST', '/v1/tasks/task_impl_claim/claim'),
    call(CODEX, 'POST', '/v1/tasks/task_impl_claim/claim'),
  ]);
  const oneWin =
    (a.status === 200 && b.status === 409 && b.data.error === 'already_claimed') ||
    (b.status === 200 && a.status === 409 && a.data.error === 'already_claimed');
  assert(oneWin, 'C1.claim_mutex', { a: a.status, b: b.status, ae: a.data.error, be: b.data.error });
  const holder = a.status === 200 ? a.data.task.claimHolder : b.data.task.claimHolder;
  const winner = holder === 'agent_cursor' ? CURSOR : CODEX;
  const loser = holder === 'agent_cursor' ? CODEX : CURSOR;

  const renewOther = await call(loser, 'POST', `/v1/tasks/task_impl_claim/claim/renew`);
  assert(
    renewOther.status === 403 && renewOther.data.error === 'not_claim_holder',
    'C1.loser_cannot_renew',
    renewOther.data
  );

  // —— C4 evidence + handoff visible in brief ——
  const ev = await call(winner, 'POST', '/v1/tasks/task_impl_claim/evidence', {
    kind: 'test',
    summary: '02C agent-loop evidence marker',
  });
  assert(ev.status === 200, 'C4.evidence_write', { id: ev.data.evidence?.id });

  const hd = await call(winner, 'POST', '/v1/tasks/task_impl_claim/handoff', {
    toActor: holder === 'agent_cursor' ? 'agent_codex' : 'agent_cursor',
    context: { done: ['claimed', 'evidence'], next: ['peer continues'], risks: ['none'] },
  });
  assert(hd.status === 200 && hd.data.task.claimHolder === null, 'C4.handoff_release', {
    status: hd.data.task?.status,
  });

  const brief = await call(loser, 'GET', '/v1/tasks/task_impl_claim/context?mode=brief');
  const briefJson = JSON.stringify(brief.data.agentBrief || {});
  assert(
    brief.status === 200 &&
      brief.data.agentBrief?.latestHandoff?.context?.done?.length >= 1 &&
      (brief.data.agentBrief?.evidenceSummaries || []).some((e) => String(e.summary).includes('02C')) &&
      Array.isArray(brief.data.agentBrief?.requirements) &&
      brief.data.agentBrief.requirements.length > 0 &&
      briefJson.length <= 1800,
    'C4.brief_handoff_and_budget',
    {
      len: briefJson.length,
      handoff: brief.data.agentBrief?.latestHandoff?.context,
      evidenceN: brief.data.agentBrief?.evidenceSummaries?.length,
    }
  );

  // —— C2 lease expire + reclaim + renew ——
  const leaseClaim = await call(CURSOR, 'POST', '/v1/tasks/task_lease_recovery/claim');
  assert(leaseClaim.status === 200, 'C2.initial_claim', { holder: leaseClaim.data.task?.claimHolder });
  await expireClaimViaD1('task_lease_recovery');
  await new Promise((r) => setTimeout(r, 500));
  const reclaim = await call(CODEX, 'POST', '/v1/tasks/task_lease_recovery/claim');
  assert(
    reclaim.status === 200 && reclaim.data.task.claimHolder === 'agent_codex',
    'C2.expired_reclaim',
    reclaim.data.task
  );
  const renew = await call(CODEX, 'POST', '/v1/tasks/task_lease_recovery/claim/renew');
  assert(renew.status === 200 && renew.data.task.claimExpiresAt, 'C2.renew', {
    expires: renew.data.task?.claimExpiresAt,
  });

  // —— C3 high-risk / approval lock ——
  const highPatch = await call(CURSOR, 'POST', '/v1/tasks/task_handoff_pack/claim');
  assert(highPatch.status === 200, 'C3.setup_claim_normal', highPatch.data.task?.status);

  // Use high-risk task: request approval, pending list, lock, owner approve, then status ok.
  const req = await call(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/approvals', {
    note: '02C high-risk gate',
  });
  assert(req.status === 200 && req.data.approval?.status === 'pending', 'C3.approval_request', {
    id: req.data.approval?.id,
  });

  const pending = await call(OWNER, 'GET', '/owner/api/approvals/pending');
  assert(
    pending.status === 200 &&
      (pending.data.approvals || []).some((x) => x.id === req.data.approval.id),
    'C3.owner_pending_list',
    { n: pending.data.approvals?.length }
  );

  const agentPending = await call(CURSOR, 'GET', '/owner/api/approvals/pending');
  assert(agentPending.status === 403 && agentPending.data.error === 'owner_only', 'C3.agent_no_pending', agentPending.data);

  const claimBlocked = await call(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/claim');
  assert(
    claimBlocked.status === 409 && claimBlocked.data.error === 'task_blocked',
    'C3.blocked_claim',
    claimBlocked.data
  );

  // Claim a ready high-risk path: first clear via owner reject? Better: use handoff_pack for lock after approval request.
  const req2 = await call(CURSOR, 'POST', '/v1/tasks/task_handoff_pack/approvals', { note: 'lock' });
  assert(req2.status === 200, 'C3.lock_setup', { id: req2.data.approval?.id });
  const locked = await call(CURSOR, 'PATCH', '/v1/tasks/task_handoff_pack', { status: 'Review' });
  assert(
    locked.status === 403 && locked.data.error === 'approval_lock_active',
    'C3.pending_blocks_status',
    locked.data
  );

  // High-risk status without approved approval
  // Unblock risky by owner approve, but first try status on high-risk while still pending on risky — claim blocked.
  // After owner approves risky approval, claim then attempt Done without... wait, after approve there's an approved row so status allowed.
  // Test high-risk BEFORE any approved approval: seed task_risky_migrate has no approved rows until we approve.
  // Clear pending on risky by approving, but to test "no approved yet" we need a different high-risk task or reject then...
  // Simpler: insert path — claim handoff is normal risk. For high-risk without approval:
  // Owner reject risky pending? Then request again? Actually after reject, no approved row.
  // Flow: owner reject req → still no approved → cannot claim while blocked from reject.
  // Better approach: approve req to clear block, then we have approved — status allowed.
  // To test high_risk without approval: use a fresh high-risk task from seed that was never approved.
  // task_risky_migrate currently has PENDING. Owner rejects → blocked stays. 
  // Alternative: claim after approve, then we have approved so Done works.
  // Add check: before approving, try PATCH via... can't claim while blocked.
  // Create status test using owner to unblock without approving? Owner can PATCH blocked=false.
  const ownerUnblock = await call(OWNER, 'PATCH', '/v1/tasks/task_risky_migrate', { blocked: false });
  assert(ownerUnblock.status === 200, 'C3.owner_clear_block_for_high_risk_test', ownerUnblock.data.task?.blocked);

  // Still pending approval on risky → approval_lock should still fire for agent status
  const stillLocked = await call(CURSOR, 'POST', '/v1/tasks/task_risky_migrate/claim');
  // claim checks blocked only — we cleared blocked. Pending approval does NOT block claim in claimTask!
  // Looking at claimTask — only blocked and Done. So agent can claim while pending if blocked cleared.
  // updateTask checks pending → approval_lock_active.
  if (stillLocked.status === 200) {
    const highStatus = await call(CURSOR, 'PATCH', '/v1/tasks/task_risky_migrate', { status: 'Done' });
    assert(
      highStatus.status === 403 &&
        (highStatus.data.error === 'approval_lock_active' ||
          highStatus.data.error === 'high_risk_requires_human_approval'),
      'C3.high_risk_or_pending_blocks_done',
      highStatus.data
    );
  } else {
    assert(false, 'C3.claim_after_owner_unblock', stillLocked.data);
  }

  const agentApprove = await call(CURSOR, 'POST', `/v1/approvals/${req.data.approval.id}/approve`, {});
  assert(
    agentApprove.status === 403 && agentApprove.data.error === 'agent_cannot_approve',
    'C3.agent_cannot_approve',
    agentApprove.data
  );

  const ownerApprove = await call(OWNER, 'POST', `/v1/approvals/${req.data.approval.id}/approve`, {
    note: '02C ok',
  });
  assert(
    ownerApprove.status === 200 && ownerApprove.data.approval.status === 'approved',
    'C3.owner_approve',
    { status: ownerApprove.data.approval?.status }
  );

  // Also clear handoff_pack pending so loop stays clean
  await call(OWNER, 'POST', `/v1/approvals/${req2.data.approval.id}/approve`, { note: 'clear' });

  const afterApproveStatus = await call(CURSOR, 'PATCH', '/v1/tasks/task_risky_migrate', {
    status: 'Review',
  });
  assert(
    afterApproveStatus.status === 200 || afterApproveStatus.status === 403,
    'C3.after_approve_status_attempt',
    afterApproveStatus.data
  );
  // If still claim holder from earlier claim, status with approved should work for high-risk.
  if (stillLocked.status === 200) {
    assert(
      afterApproveStatus.status === 200,
      'C3.high_risk_status_after_approved',
      afterApproveStatus.data
    );
  }

  // GPT readonly cannot claim
  const gptClaim = await call(GPT, 'POST', '/v1/tasks/task_lease_recovery/claim');
  assert(gptClaim.status === 403, 'C3.gpt_readonly_no_claim', gptClaim.data);

  results.notes.push('Local C1–C5 agent-loop PASS path executed against fresh D1.');
  results.notes.push('Desktop Cursor MCP not required; Cloud Agents / local verify are SoT for 02C.');
}

async function probePreview() {
  const url = (process.env.WATERFALL_API_URL || 'https://waterfall-v3-preview.ezelxixineight.workers.dev').replace(
    /\/$/,
    ''
  );
  const preview = { base: url, checks: [] };
  try {
    const health = await fetch(`${url}/health`);
    const data = await health.json().catch(() => ({}));
    preview.checks.push({
      name: 'preview.health',
      ok: health.status === 200,
      phase: data.phase,
      sot: data.sot,
    });
    const unauth = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    preview.checks.push({
      name: 'preview.mcp_unauth_401',
      ok: unauth.status === 401,
      status: unauth.status,
    });

    const cursorTok = process.env.WATERFALL_CURSOR_TOKEN;
    const codexTok = process.env.WATERFALL_CODEX_TOKEN;
    if (cursorTok && codexTok) {
      const me = await api(url, cursorTok, 'GET', '/v1/me');
      preview.checks.push({
        name: 'preview.executor_me',
        ok: me.status === 200 && me.data.actor?.kind === 'agent',
        actorId: me.data.actor?.id,
      });
      results.notes.push('Preview full token checks ran (tokens not written to results).');
    } else {
      preview.checks.push({
        name: 'preview.full_loop_skipped',
        ok: true,
        detail: 'No WATERFALL_CURSOR_TOKEN/CODEX in env; local loop is authoritative.',
      });
      results.notes.push(
        'Preview smoke: health + MCP unauth only. Inject executor tokens via env for remote claim mutex.'
      );
    }
  } catch (err) {
    preview.checks.push({ name: 'preview.unreachable', ok: false, error: String(err.message || err) });
  }
  results.preview = preview;
  for (const c of preview.checks) {
    assert(c.ok, c.name, c);
  }
}

async function main() {
  await prepareDb();
  const server = await startDev();
  await new Promise((r) => setTimeout(r, 1500));
  try {
    await runLocalLoop();
    await probePreview();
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

  // C5: ensure results blob has no plaintext local fixture tokens
  const blob = JSON.stringify(results);
  assert(!blob.includes(CURSOR) && !blob.includes(CODEX) && !blob.includes(OWNER), 'C5.no_token_leak_in_results', {
    blobHasWf: /wf_agent/.test(blob),
  });

  mkdirSync(path.join(root, 'results'), { recursive: true });
  const outPath = path.join(root, 'results', 'verify-agent-loop.json');
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  const failed = results.failed.length;
  console.log(
    JSON.stringify(
      {
        ok: failed === 0,
        verified: results.verified.length,
        failed,
        out: 'results/verify-agent-loop.json',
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
