#!/usr/bin/env node
/** Unit checks for assertCredentialManager / resolveScopes / isLocalDevEnv (no secrets). */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCredentialManager, resolveScopes } from '../src/credentials.js';
import { isLocalDevEnv, parseOwnerEmailAllowlist } from '../src/auth.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = { verified: [], failed: [] };

function assert(cond, name, detail) {
  if (cond) results.verified.push({ name, detail });
  else results.failed.push({ name, detail });
}

assert(isLocalDevEnv({ WATERFALL_ENV: 'local' }) === true, 'env.local_true');
assert(isLocalDevEnv({ WATERFALL_ENV: 'preview' }) === false, 'env.preview_false');
assert(isLocalDevEnv({}) === false, 'env.missing_false');

assert(
  assertCredentialManager({ kind: 'owner', auth: 'cloudflare_access' }, { WATERFALL_ENV: 'preview' }) ===
    null,
  'mgr.remote_access_ok'
);
assert(
  assertCredentialManager({ kind: 'owner', auth: 'owner_dev_token' }, { WATERFALL_ENV: 'preview' })
    ?.error === 'access_owner_required',
  'mgr.remote_rejects_dev_even_without_access_vars'
);
assert(
  assertCredentialManager({ kind: 'owner', auth: 'owner_dev_token' }, {})?.error ===
    'access_owner_required',
  'mgr.remote_default_rejects_dev'
);
assert(
  assertCredentialManager({ kind: 'owner', auth: 'owner_dev_token' }, { WATERFALL_ENV: 'local' }) ===
    null,
  'mgr.local_dev_ok'
);
assert(
  resolveScopes({ scopes: ['planning:write'] }).error === 'reserved_scopes_forbidden',
  'scopes.reserved_forbidden'
);
assert(
  parseOwnerEmailAllowlist({ OWNER_EMAIL_ALLOWLIST: 'A@X.com, b@y.com' }).join(',') ===
    'a@x.com,b@y.com',
  'allowlist.parse'
);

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
