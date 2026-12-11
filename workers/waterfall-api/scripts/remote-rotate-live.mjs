#!/usr/bin/env node
/**
 * Phase 02A D-4 — revoke lost live ids (keep audit rows) and mint NEW successor ids.
 *
 * Remote Preview with ACCESS_* configured: requires Cloudflare Access Owner JWT
 * (CF_Access JWT / service token), NOT OWNER_DEV_TOKEN (D-2).
 *
 * Local / Access-unset: OWNER_DEV_TOKEN allowed.
 *
 * Writes plaintext once to gitignored results/remote-agent-tokens.json.
 * Never logs full tokens.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.WATERFALL_PREVIEW_URL || 'https://waterfall-v3-preview.ezelxixineight.workers.dev';
const OWNER = process.env.OWNER_DEV_TOKEN;
const ACCESS_JWT = process.env.CF_ACCESS_JWT || process.env.WATERFALL_ACCESS_JWT;

const SPECS = [
  {
    revokeId: 'agent_cursor_live',
    newId: 'agent_cursor_02a',
    name: 'Cursor Worker 02A',
    template: 'executor',
  },
  {
    revokeId: 'agent_codex_live',
    newId: 'agent_codex_02a',
    name: 'Codex Worker 02A',
    template: 'executor',
  },
  {
    revokeId: 'agent_gpt_live',
    newId: 'agent_gpt_02a',
    name: 'GPT Read-only 02A',
    template: 'readonly',
  },
];

function authHeaders(mutating) {
  const h = { 'Content-Type': 'application/json' };
  if (mutating) h['X-Waterfall-Owner'] = '1';
  if (ACCESS_JWT) {
    h['Cf-Access-Jwt-Assertion'] = ACCESS_JWT;
  } else if (OWNER) {
    h.Authorization = `Bearer ${OWNER}`;
  }
  return h;
}

async function api(method, p, body) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: authHeaders(method !== 'GET'),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  if (!ACCESS_JWT && !OWNER) {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'auth_missing',
        hint: 'Set CF_ACCESS_JWT for remote (required when ACCESS_* configured) or OWNER_DEV_TOKEN for local-only.',
      })
    );
    process.exit(2);
  }

  const r = await api('POST', '/owner/api/credentials/reissue-lost', { specs: SPECS });
  if (r.status === 403 && r.data?.error === 'access_owner_required') {
    console.error(
      JSON.stringify({
        ok: false,
        blocked: 'access_owner_required',
        note: 'Remote management rejects OWNER_DEV_TOKEN when Access is configured. Use Access Owner JWT via /owner Console or CF_ACCESS_JWT.',
      })
    );
    process.exit(3);
  }
  if (r.status !== 200 || !r.data?.ok) {
    console.error(JSON.stringify({ ok: false, status: r.status, error: r.data?.error || r.data }));
    process.exit(1);
  }

  const agents = (r.data.minted || []).map((m) => ({
    id: m.credential.id,
    name: m.credential.name,
    scopes: m.credential.scopes,
    replaces: m.replaces,
    token: m.token,
  }));

  for (const a of agents) {
    console.log(JSON.stringify({ minted: a.id, replaces: a.replaces, hasToken: true }));
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, 'remote-agent-tokens.json'),
    JSON.stringify(
      {
        rotatedAt: new Date().toISOString(),
        base: BASE,
        policy: 'D-4 revoke-then-new-id',
        revoked: r.data.revoked,
        agents,
      },
      null,
      2
    )
  );

  console.log(
    JSON.stringify({
      ok: true,
      tokensFile: 'results/remote-agent-tokens.json',
      revokedCount: (r.data.revoked || []).length,
      mintedCount: agents.length,
      note: 'Store tokens in a password manager; file is gitignored. Old plaintext was not held in this script — verify old request only if you still have a copy.',
    })
  );
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
