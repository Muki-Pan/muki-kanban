#!/usr/bin/env node
/**
 * Revoke repo-known fixture credentials on remote D1 and insert random live credentials.
 * Writes plaintext once to results/remote-agent-tokens.json (gitignored).
 */
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FIXTURE_HASHES = [
  '4f79befbf97e04db9df5235157729ee6efe5912f0a5d4d314c9b08a758a664c7',
  '0c72b2db24d92e577040281507bb44eb11afd917e19217093a19ad0fd2a38963',
  'cc8aec022d540479a3a4ec971161e2719dd362a311be4c80a3293b517fb0a726',
];

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', ['wrangler', ...args], {
      cwd: root,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (b) => {
      out += b;
    });
    child.stderr.on('data', (b) => {
      err += b;
    });
    child.on('exit', (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${args.join(' ')}\n${err}\n${out}`));
    });
  });
}

function token() {
  return `wf_live_${randomBytes(24).toString('base64url')}`;
}

function sha(t) {
  return createHash('sha256').update(t).digest('hex');
}

function esc(s) {
  return String(s).replace(/'/g, "''");
}

async function main() {
  if (!process.env.CLOUDFLARE_API_TOKEN) {
    console.error(JSON.stringify({ ok: false, error: 'CLOUDFLARE_API_TOKEN_missing' }));
    process.exit(2);
  }

  const now = new Date().toISOString();
  const agents = [
    {
      id: 'agent_cursor_live',
      name: 'Cursor Worker Live',
      scopes: '["tasks:read","tasks:claim","tasks:update","evidence:write","handoff:write","approvals:request"]',
      plaintext: token(),
    },
    {
      id: 'agent_codex_live',
      name: 'Codex Worker Live',
      scopes: '["tasks:read","tasks:claim","tasks:update","evidence:write","handoff:write","approvals:request"]',
      plaintext: token(),
    },
    {
      id: 'agent_gpt_live',
      name: 'GPT Read-only Live',
      scopes: '["tasks:read","evidence:read","handoff:read"]',
      plaintext: token(),
    },
  ];

  const revokeSql = [
    `UPDATE agent_credentials SET revoked_at = '${esc(now)}' WHERE token_hash IN (${FIXTURE_HASHES.map((h) => `'${h}'`).join(',')});`,
    `UPDATE agent_credentials SET revoked_at = '${esc(now)}' WHERE id IN ('agent_cursor','agent_codex','agent_gpt') AND revoked_at IS NULL;`,
  ].join('\n');

  const insertSql = agents
    .map(
      (a) =>
        `INSERT INTO agent_credentials (id, owner_id, name, token_hash, scopes_json, revoked_at, last_used_at, created_at)
         VALUES ('${esc(a.id)}', 'user_owner', '${esc(a.name)}', '${sha(a.plaintext)}', '${esc(a.scopes)}', NULL, NULL, '${esc(now)}')
         ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash, scopes_json=excluded.scopes_json, revoked_at=NULL, name=excluded.name;`
    )
    .join('\n');

  await run(['d1', 'execute', 'waterfall-v3-preview', '--remote', '-y', '--command', revokeSql]);
  await run(['d1', 'execute', 'waterfall-v3-preview', '--remote', '-y', '--command', insertSql]);

  const outDir = path.join(root, 'results');
  mkdirSync(outDir, { recursive: true });
  const payload = {
    createdAt: now,
    note: 'gitignored plaintext; fixture tokens must 401 on remote',
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      token: a.plaintext,
      scopes: JSON.parse(a.scopes),
    })),
  };
  writeFileSync(path.join(outDir, 'remote-agent-tokens.json'), JSON.stringify(payload, null, 2));
  console.log(
    JSON.stringify(
      {
        ok: true,
        revokedFixtureHashes: FIXTURE_HASHES.length,
        created: agents.map((a) => a.id),
        tokensFile: 'results/remote-agent-tokens.json',
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
