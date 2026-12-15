#!/usr/bin/env node
/**
 * Remote Stage B acceptance against waterfall-action-b-preview ONLY.
 * Requires:
 *   ACTION_B_PILOT_TOKEN  — agent_cursor_action_b bearer (password manager)
 *   CF_ACCESS_JWT         — Owner Access JWT for readonly GET
 * Never targets waterfall-v3-preview. Never uses local OWNER_DEV_TOKEN / local fixtures.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE =
  process.env.ACTION_B_URL || 'https://waterfall-action-b-preview.ezelxixineight.workers.dev';
const OLD = 'https://waterfall-v3-preview.ezelxixineight.workers.dev';
const PILOT = process.env.ACTION_B_PILOT_TOKEN;
const JWT = process.env.CF_ACCESS_JWT || process.env.WATERFALL_ACCESS_JWT;
const READONLY = process.env.WATERFALL_READONLY_TOKEN; // existing Connector readonly — for negative + old-env check only

if (/waterfall-v3-preview/.test(BASE)) {
  console.error(JSON.stringify({ ok: false, error: 'refusing_connector_url' }));
  process.exit(1);
}

const results = { ux: { verified: [], failed: [] }, tech: { verified: [], failed: [] }, notes: [] };

function assert(bucket, cond, name, detail) {
  const b = results[bucket];
  if (cond) b.verified.push({ name, detail });
  else b.failed.push({ name, detail });
}

async function api(url, { token, jwt, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (jwt) headers['Cf-Access-Jwt-Assertion'] = jwt;
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function mcp(token, method, params) {
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function toolPayload(rpc) {
  const text = rpc?.result?.content?.[0]?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function main() {
  const healthNew = await api(`${BASE}/health`);
  assert(
    'tech',
    healthNew.status === 200 &&
      healthNew.data.service === 'waterfall-action-b-preview' &&
      healthNew.data.actionLoop === 'B',
    'tech.new_health_action_b',
    healthNew.data
  );

  const healthOld = await api(`${OLD}/health`);
  assert(
    'tech',
    healthOld.status === 200 &&
      healthOld.data.service === 'waterfall-v3-preview' &&
      healthOld.data.actionLoop == null,
    'tech.old_preview_unaffected',
    healthOld.data
  );

  if (READONLY) {
    const oldMe = await api(`${OLD}/v1/me`, { token: READONLY });
    assert(
      'tech',
      oldMe.status === 200 && oldMe.data.actor?.id === 'agent_gpt_02a_readonly',
      'tech.connector_readonly_still_works',
      { id: oldMe.data.actor?.id }
    );
    const newMe = await api(`${BASE}/v1/me`, { token: READONLY });
    assert(
      'tech',
      newMe.status === 401,
      'tech.connector_token_not_valid_on_action_b',
      newMe
    );
  }

  const noAuth = await api(`${BASE}/v1/actions`, {
    method: 'POST',
    body: {
      projectId: 'proj_waterfall_v3',
      title: 'no',
      suggestedPriority: 'low',
      suggestionKey: 'noauth',
    },
  });
  assert('tech', noAuth.status === 401, 'tech.unauthorized_cannot_write', noAuth);

  if (!PILOT || !JWT) {
    results.notes.push('Missing ACTION_B_PILOT_TOKEN and/or CF_ACCESS_JWT — UX path not run.');
    finish(false);
    return;
  }

  const ownerMe = await api(`${BASE}/owner/api/me`, { jwt: JWT });
  assert(
    'tech',
    ownerMe.status === 200 &&
      ownerMe.data.actor?.kind === 'owner' &&
      ownerMe.data.actor?.auth === 'cloudflare_access',
    'tech.owner_access_verified',
    { auth: ownerMe.data.actor?.auth, kind: ownerMe.data.actor?.kind }
  );

  const suggestKey = `action-b-preview-smoke-${Date.now()}`;
  const mcpSuggest = await mcp(PILOT, 'tools/call', {
    name: 'suggest_owner_action',
    arguments: {
      projectId: 'proj_waterfall_v3',
      title: 'Action B Preview smoke',
      reason: 'Isolated Preview remote MCP acceptance',
      suggestedPriority: 'high',
      suggestionKey: suggestKey,
      phaseId: 'phase_01b',
    },
  });
  const mcpBody = toolPayload(mcpSuggest.data);
  assert(
    'ux',
    mcpSuggest.status === 200 && mcpBody?.ok === true && mcpBody?.action?.bucket === 'inbox',
    'ux.1_mcp_suggest_one_action',
    mcpBody
  );
  const actionId = mcpBody?.action?.id;

  const ownerRead = await api(`${BASE}/owner/api/actions`, { jwt: JWT });
  const seen = (ownerRead.data.actions || []).find((a) => a.id === actionId);
  assert(
    'ux',
    ownerRead.status === 200 && seen && seen.bucket === 'inbox' && seen.title.includes('Preview smoke'),
    'ux.2_owner_access_read',
    { status: ownerRead.status, seen }
  );

  const mcpDup = await mcp(PILOT, 'tools/call', {
    name: 'suggest_owner_action',
    arguments: {
      projectId: 'proj_waterfall_v3',
      title: 'Action B Preview smoke',
      reason: 'Isolated Preview remote MCP acceptance',
      suggestedPriority: 'high',
      suggestionKey: suggestKey,
    },
  });
  const dupBody = toolPayload(mcpDup.data);
  const again = await api(`${BASE}/owner/api/actions`, { jwt: JWT });
  const same = (again.data.actions || []).filter((a) => a.suggestionKey === suggestKey);
  assert(
    'ux',
    dupBody?.idempotent === true && dupBody?.action?.id === actionId && same.length === 1,
    'ux.3_duplicate_no_second_row',
    { idempotent: dupBody?.idempotent, count: same.length }
  );

  if (READONLY) {
    const denied = await mcp(READONLY, 'tools/call', {
      name: 'suggest_owner_action',
      arguments: {
        projectId: 'proj_waterfall_v3',
        title: 'should fail',
        suggestedPriority: 'low',
        suggestionKey: 'denied-key',
      },
    });
    // readonly token is not even in action-b D1 → unauthorized at MCP layer
    assert(
      'tech',
      denied.status === 401 || toolPayload(denied.data)?.error === 'forbidden_scope',
      'tech.unauthorized_agent_cannot_suggest',
      { status: denied.status, payload: toolPayload(denied.data) }
    );
  }

  results.notes.push('Env reused for Stage C/D later; C not implemented this round.');
  finish(results.ux.failed.length === 0 && results.tech.failed.length === 0);
}

function finish(ok) {
  const summary = {
    ok,
    base: BASE,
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
  mkdirSync(path.join(root, 'results'), { recursive: true });
  writeFileSync(path.join(root, 'results', 'verify-action-b-preview.json'), JSON.stringify(summary, null, 2));
  console.log(
    JSON.stringify({
      ok: summary.ok,
      uxVerified: summary.ux.verifiedCount,
      uxFailed: summary.ux.failedCount,
      techVerified: summary.tech.verifiedCount,
      techFailed: summary.tech.failedCount,
    })
  );
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
