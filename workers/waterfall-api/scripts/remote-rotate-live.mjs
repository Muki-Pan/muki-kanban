#!/usr/bin/env node
/**
 * Phase 02A D-4 — revoke lost live ids then mint NEW successor ids.
 * Uses independent revoke + mint calls (no batch reissue-lost).
 *
 * Remote: requires CF_ACCESS_JWT (Access Owner). OWNER_DEV_TOKEN is rejected remotely.
 * Local: WATERFALL_ENV=local + OWNER_DEV_TOKEN.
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
  if (ACCESS_JWT) h['Cf-Access-Jwt-Assertion'] = ACCESS_JWT;
  else if (OWNER) h.Authorization = `Bearer ${OWNER}`;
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
    console.error(JSON.stringify({ ok: false, error: 'auth_missing', hint: 'CF_ACCESS_JWT required on remote' }));
    process.exit(2);
  }

  const revoked = [];
  const agents = [];

  for (const spec of SPECS) {
    const rev = await api('POST', `/owner/api/credentials/${encodeURIComponent(spec.revokeId)}/revoke`, {});
    if (rev.status === 403 && rev.data?.error === 'access_owner_required') {
      console.error(JSON.stringify({ ok: false, blocked: 'access_owner_required', id: spec.revokeId }));
      process.exit(3);
    }
    if (rev.status === 200 || (rev.status === 409 && rev.data?.error === 'already_revoked')) {
      revoked.push({ id: spec.revokeId, status: rev.status, error: rev.data?.error || null });
      console.log(JSON.stringify({ revoked: spec.revokeId, status: rev.status }));
    } else if (rev.status === 404) {
      revoked.push({ id: spec.revokeId, missing: true });
      console.log(JSON.stringify({ revoked: spec.revokeId, missing: true }));
    } else {
      console.error(JSON.stringify({ ok: false, step: 'revoke', id: spec.revokeId, status: rev.status, error: rev.data?.error }));
      process.exit(1);
    }

    const mint = await api('POST', '/owner/api/credentials', {
      id: spec.newId,
      name: spec.name,
      template: spec.template,
    });
    if (mint.status !== 200 || !mint.data?.token) {
      console.error(
        JSON.stringify({ ok: false, step: 'mint', id: spec.newId, status: mint.status, error: mint.data?.error })
      );
      process.exit(1);
    }
    agents.push({
      id: spec.newId,
      name: spec.name,
      scopes: mint.data.credential?.scopes,
      replaces: spec.revokeId,
      token: mint.data.token,
    });
    console.log(JSON.stringify({ minted: spec.newId, replaces: spec.revokeId, hasToken: true }));
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, 'remote-agent-tokens.json'),
    JSON.stringify(
      {
        rotatedAt: new Date().toISOString(),
        base: BASE,
        policy: 'D-4 independent revoke then mint',
        revoked,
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
      revokedCount: revoked.length,
      mintedCount: agents.length,
    })
  );
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
