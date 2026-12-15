#!/usr/bin/env node
/**
 * Mint Stage B pilot credential on waterfall-action-b-preview ONLY.
 * Requires Cloudflare Access Owner JWT (CF_ACCESS_JWT). Never uses OWNER_DEV_TOKEN remotely.
 *
 * Usage:
 *   CF_ACCESS_JWT=... ACTION_B_URL=https://waterfall-action-b-preview.ezelxixineight.workers.dev \
 *     node scripts/mint-action-b-pilot.mjs
 *
 * Writes token once to results/action-b-pilot-token.local.json (gitignored). Do not paste into chat.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE =
  process.env.ACTION_B_URL || 'https://waterfall-action-b-preview.ezelxixineight.workers.dev';
const JWT = process.env.CF_ACCESS_JWT || process.env.WATERFALL_ACCESS_JWT;

if (!JWT) {
  console.error(
    JSON.stringify({
      ok: false,
      error: 'CF_ACCESS_JWT_required',
      hint: 'Access-authenticate as Owner, then export Cf-Access-Jwt-Assertion value',
    })
  );
  process.exit(1);
}

if (/waterfall-v3-preview/.test(BASE)) {
  console.error(JSON.stringify({ ok: false, error: 'refusing_connector_preview_url' }));
  process.exit(1);
}

async function main() {
  const me = await fetch(`${BASE}/owner/api/me`, {
    headers: { 'Cf-Access-Jwt-Assertion': JWT, Accept: 'application/json' },
  });
  const meBody = await me.json().catch(() => ({}));
  if (me.status !== 200 || meBody.actor?.kind !== 'owner' || meBody.actor?.auth !== 'cloudflare_access') {
    console.error(
      JSON.stringify({
        ok: false,
        error: 'owner_access_not_verified',
        status: me.status,
        actorAuth: meBody.actor?.auth || null,
      })
    );
    process.exit(1);
  }

  const res = await fetch(`${BASE}/owner/api/credentials`, {
    method: 'POST',
    headers: {
      'Cf-Access-Jwt-Assertion': JWT,
      'Content-Type': 'application/json',
      'X-Waterfall-Owner': '1',
    },
    body: JSON.stringify({
      id: 'agent_cursor_action_b',
      name: 'Cursor Action B Pilot',
      template: 'executor',
      scopes: [
        'tasks:read',
        'tasks:claim',
        'tasks:update',
        'evidence:write',
        'handoff:write',
        'approvals:request',
        'actions:suggest',
      ],
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status !== 200 || !body.ok || !body.token) {
    console.error(JSON.stringify({ ok: false, status: res.status, body }));
    process.exit(1);
  }

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'action-b-pilot-token.local.json');
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        id: body.credential.id,
        name: body.credential.name,
        scopes: body.credential.scopes,
        token: body.token,
        baseUrl: BASE,
        mintedAt: new Date().toISOString(),
        note: 'Save token to password manager then delete this file. Never commit.',
      },
      null,
      2
    )
  );

  console.log(
    JSON.stringify({
      ok: true,
      id: body.credential.id,
      scopes: body.credential.scopes,
      hasActionsSuggest: body.credential.scopes.includes('actions:suggest'),
      tokenWrittenTo: 'results/action-b-pilot-token.local.json',
      baseUrl: BASE,
    })
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
