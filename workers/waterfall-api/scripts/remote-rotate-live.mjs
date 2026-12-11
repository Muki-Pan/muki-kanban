#!/usr/bin/env node
/**
 * Phase 02A — rotate live agent credentials on Preview via Owner Bearer.
 * Requires OWNER_DEV_TOKEN (or equivalent owner bearer) in env.
 * Writes plaintext ONCE to gitignored results/remote-agent-tokens.json.
 * Never logs full tokens.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.WATERFALL_PREVIEW_URL || 'https://waterfall-v3-preview.ezelxixineight.workers.dev';
const OWNER = process.env.OWNER_DEV_TOKEN;

const LIVE = [
  { id: 'agent_cursor_live', name: 'Cursor Worker Live', template: 'executor' },
  { id: 'agent_codex_live', name: 'Codex Worker Live', template: 'executor' },
  { id: 'agent_gpt_live', name: 'GPT Read-only Live', template: 'readonly' },
];

async function api(method, p, body) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: {
      Authorization: `Bearer ${OWNER}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  if (!OWNER) {
    console.error(JSON.stringify({ ok: false, error: 'OWNER_DEV_TOKEN_missing' }));
    process.exit(2);
  }

  const agents = [];
  for (const spec of LIVE) {
    let r = await api('POST', `/v1/credentials/${encodeURIComponent(spec.id)}/rotate`, {
      name: spec.name,
      template: spec.template,
    });
    if (r.status === 404) {
      r = await api('POST', '/v1/credentials', {
        id: spec.id,
        name: spec.name,
        template: spec.template,
      });
    }
    if (r.status !== 200 || !r.data.token) {
      console.error(
        JSON.stringify({
          ok: false,
          step: spec.id,
          status: r.status,
          error: r.data?.error || 'rotate_or_mint_failed',
        })
      );
      process.exit(1);
    }
    agents.push({
      id: spec.id,
      name: spec.name,
      scopes: r.data.credential?.scopes,
      token: r.data.token,
    });
    // Do not print token
    console.log(JSON.stringify({ rotated: spec.id, hasToken: true }));
  }

  // Verify new vs claim
  const cursor = agents.find((a) => a.id === 'agent_cursor_live');
  const gpt = agents.find((a) => a.id === 'agent_gpt_live');
  const me = await fetch(`${BASE}/v1/me`, {
    headers: { Authorization: `Bearer ${cursor.token}` },
  }).then(async (res) => ({ status: res.status, data: await res.json().catch(() => ({})) }));
  const gptClaim = await fetch(`${BASE}/v1/tasks/task_impl_claim/claim`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${gpt.token}`, 'Content-Type': 'application/json' },
  }).then(async (res) => ({ status: res.status, data: await res.json().catch(() => ({})) }));

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, 'remote-agent-tokens.json'),
    JSON.stringify({ rotatedAt: new Date().toISOString(), base: BASE, agents }, null, 2)
  );

  console.log(
    JSON.stringify({
      ok: me.status === 200 && me.data.actor?.id === 'agent_cursor_live' && gptClaim.status === 403,
      tokensFile: 'results/remote-agent-tokens.json',
      cursorMe: me.data?.actor?.id,
      gptClaimStatus: gptClaim.status,
      note: 'Store tokens in a password manager; file is gitignored.',
    })
  );
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
