#!/usr/bin/env node
/** Unit checks for assertCredentialManager / resolveScopes (no secrets). */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCredentialManager, resolveScopes } from '../src/credentials.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = { verified: [], failed: [] };

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
}

const accessEnv = { ACCESS_TEAM_DOMAIN: 'team.example.com', ACCESS_AUD: 'aud' };
const localEnv = {};

assert(
  assertCredentialManager({ kind: 'owner', auth: 'cloudflare_access' }, accessEnv) === null,
  'mgr.access_ok'
);
assert(
  assertCredentialManager({ kind: 'owner', auth: 'owner_dev_token' }, accessEnv)?.error ===
    'access_owner_required',
  'mgr.remote_rejects_dev_token',
  assertCredentialManager({ kind: 'owner', auth: 'owner_dev_token' }, accessEnv)
);
assert(
  assertCredentialManager({ kind: 'owner', auth: 'owner_dev_token' }, localEnv) === null,
  'mgr.local_dev_ok'
);
assert(
  assertCredentialManager({ kind: 'agent', auth: 'agent_credential' }, localEnv)?.error === 'owner_only',
  'mgr.agent_denied'
);
assert(
  resolveScopes({ scopes: ['planning:write'] }).error === 'reserved_scopes_forbidden',
  'scopes.reserved_forbidden'
);
assert(resolveScopes({ template: 'readonly' }).ok === true, 'scopes.readonly_ok');

const outDir = path.join(root, 'results');
mkdirSync(outDir, { recursive: true });
const summary = {
  ok: results.failed.length === 0,
  verifiedCount: results.verified.length,
  failedCount: results.failed.length,
  ...results,
  finishedAt: new Date().toISOString(),
};
writeFileSync(path.join(outDir, 'verify-cred-manager.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ok: summary.ok, verifiedCount: summary.verifiedCount, failedCount: summary.failedCount }));
if (!summary.ok) process.exit(1);
