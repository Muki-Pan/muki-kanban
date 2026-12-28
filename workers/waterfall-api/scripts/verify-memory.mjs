import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { projects, bindRepo } from '../../../skills/waterfall/scripts/contract.mjs';
import { report } from '../../../skills/waterfall/scripts/report.mjs';
import { withProjectMemory, PREVIEW_ORIGIN } from '../../../connector/lib/project-memory.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = resolve(root, '../../skills/waterfall/scripts/waterfall.mjs');
const run = promisify(execFile);
const [waterfall, lyric] = projects.map(p => bindRepo(p, 'example/private-pilot'));
const handleMcp = withProjectMemory(() => assert.fail('memory request reached the legacy handler'));
const read = p => 'memory:read:' + p.id;
const append = p => 'memory:append:' + p.id;
const path = p => '/v1/projects/' + p.id + '/memory';
const owner = randomUUID();
const old = 'wf_agent_gpt_readonly_01b_local';
const executor = 'wf_agent_codex_01b_local';
const checkpoint = (project = waterfall, baseVersion = 0) => ({
  id: randomUUID(), repo: project.repo, branch: 'feature', head: 'a'.repeat(40), pr: null,
  createdAt: new Date().toISOString(), baseVersion,
  done: '完成接口', decision: '保留只读凭证', acceptance: '本地通过，线上未测', next: '核对范围', risk: '未部署',
});

async function lab(t) {
  const dir = await mkdtemp(join(tmpdir(), 'wf-memory-'));
  const modulesRoot = resolve(root, '../..');
  const modules = {};
  const src = await readdir(join(root, 'src'));
  for (const file of [...src.filter(f => f.endsWith('.js')).map(f => 'workers/waterfall-api/src/' + f),
    'skills/waterfall/scripts/contract.mjs']) {
    modules[file] = { type: 'esm', contents: await readFile(join(modulesRoot, file), 'utf8') };
  }
  const config = {
    resourcePersistencePath: join(dir, 'db'), cf: false, enableDevRegistry: false,
    host: '127.0.0.1', port: 0, logRequests: false, telemetry: { enabled: false },
    workers: [{ config: {
      name: 'memory-test', compatibilityDate: '2026-12-01',
      manifest: { mainModule: 'workers/waterfall-api/src/index.js', modulesRoot, modules },
      env: {
        WATERFALL_ENV: { type: 'text', value: 'local' }, OWNER_DEV_TOKEN: { type: 'text', value: owner },
        WATERFALL_LYRIC_POOL_REPO: { type: 'text', value: lyric.repo },
        DB: { type: 'd1', id: 'DB' },
      }, exports: {},
    } }],
  };
  let mf;
  t.after(async () => { await mf?.dispose(); await rm(dir, { recursive: true, force: true }); });
  mf = new Miniflare(config);
  const db = await mf.getD1Database('DB');
  const files = (await readdir(join(root, 'migrations'))).filter(f => f.endsWith('.sql')).sort();
  for (const file of [...files.map(f => 'migrations/' + f), 'seeds/seed.sql', 'seeds/seed.local-credentials.sql',
    'seeds/seed.memory-projects.local.sql']) {
    const sql = (await readFile(join(root, file), 'utf8')).replace(/^--.*$/gm, '');
    for (const statement of sql.split(/;\s*$/m).map(s => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
  async function api(token, endpoint, body, method = body === undefined ? 'GET' : 'POST') {
    const res = await mf.dispatchFetch('http://localhost' + endpoint, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-Waterfall-Owner': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json(), cache: res.headers.get('cache-control') };
  }
  async function mint(scopes) {
    const res = await api(owner, '/owner/api/credentials', { name: 'Local test', scopes });
    assert.equal(res.status, 200);
    return res.data.token;
  }
  const reader = await mint(projects.map(read));
  const writer = await mint(projects.map(append));
  async function connector(project, credential = reader) {
    const request = new Request('https://connector.test/mcp', { method: 'POST', body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_project_memory', arguments: { projectId: project.id } },
    }) });
    const res = await handleMcp(request, {
      WATERFALL_API_BASE: PREVIEW_ORIGIN, WATERFALL_READONLY_TOKEN: old, WATERFALL_MEMORY_READ_TOKEN: credential,
      WATERFALL_LYRIC_POOL_REPO: lyric.repo,
    }, { fetchImpl: (url, opts) => {
      assert.equal(new URL(url).origin, PREVIEW_ORIGIN);
      assert.ok([PREVIEW_ORIGIN + '/v1/me', PREVIEW_ORIGIN + path(project)].includes(url));
      assert.equal(opts.method, 'GET');
      assert.equal(opts.redirect, 'manual');
      assert.equal(opts.headers.get('Authorization'), 'Bearer ' + credential);
      return mf.dispatchFetch(url, opts);
    } });
    return (await res.json()).result.structuredContent;
  }
  await writeFile(join(dir, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  const worktree = join(dir, 'worktree');
  await run('git', ['init', '-q', '-b', 'feature', worktree]);
  await run('git', ['-C', worktree, 'remote', 'add', 'origin', 'https://github.com/' + waterfall.repo + '.git']);
  await run('git', ['-C', worktree, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Local',
    '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'test only']);
  async function skill(home, ...args) {
    const { stdout } = await run(process.execPath, [cli, ...args, '--json'], {
      cwd: worktree,
      env: {
        HOME: dir, PATH: dir + ':' + process.env.PATH, WATERFALL_HOME: join(dir, home),
        WATERFALL_MEMORY_URL: (await mf.ready).origin,
        WATERFALL_MEMORY_READ_TOKEN: reader, WATERFALL_MEMORY_APPEND_TOKEN: writer,
      },
    });
    return JSON.parse(stdout)[0];
  }
  return { db, api, mint, writer, reader, connector, skill, restart: async () => {
    await mf.dispose();
    mf = new Miniflare(config);
    await mf.ready;
  } };
}

test('new credentials are project-bound and separate from owner, executor and readonly task templates', async t => {
  const { api, mint, reader, writer, db } = await lab(t);
  const check = checkpoint();
  for (const token of [owner, old, executor]) {
    assert.equal((await api(token, path(waterfall))).status, 403);
    assert.equal((await api(token, path(waterfall), check)).status, 403);
  }
  assert.equal((await api('missing', path(waterfall))).status, 401);
  assert.equal((await api(reader, path(waterfall), check)).status, 403);
  assert.equal((await api(writer, path(waterfall))).status, 403);
  for (const token of [reader, writer]) {
    assert.equal((await api(token, '/v1/tasks')).status, 403);
    assert.equal((await api(token, '/v1/tasks/task_impl_claim/claim', {})).status, 403);
  }
  for (const scopes of [['memory:read:*'], [read(waterfall), 'tasks:claim']]) {
    assert.equal((await api(owner, '/owner/api/credentials', { name: 'bad', scopes })).status, 400);
  }
  const single = await mint([read(waterfall), append(waterfall)]);
  assert.equal((await api(single, path(lyric))).status, 403);
  assert.equal((await api(single, path(lyric), checkpoint(lyric))).status, 403);
  assert.equal((await api(single, path(waterfall), check)).status, 200);
  const id = (await api(single, '/v1/me')).data.actor.id;
  await api(owner, '/owner/api/credentials/' + id + '/revoke', {});
  assert.equal((await api(single, path(waterfall))).status, 401);
  assert.equal((await api(single, path(waterfall), check)).status, 401);
  await db.prepare("INSERT INTO users VALUES ('other', 'other@example.invalid', datetime('now'))").run();
  await db.prepare("UPDATE projects SET owner_id = 'other' WHERE id = ?").bind(lyric.id).run();
  assert.equal((await api(reader, path(lyric))).status, 404);
  assert.equal((await api(writer, path(lyric), checkpoint(lyric))).status, 404);
});

test('concurrent writes, replay after interruption, changed payload and stale version', async t => {
  const { api, reader, writer, db } = await lab(t);
  const records = [checkpoint(), checkpoint()];
  const result = await Promise.all(records.map(c => api(writer, path(waterfall), c)));
  assert.deepEqual(result.map(r => r.status).sort(), [200, 409]);
  const winner = records[result.findIndex(r => r.status === 200)];
  const retry = await api(writer, path(waterfall), Object.fromEntries(Object.entries(winner).reverse()));
  assert.equal(retry.data.replay, true);
  assert.equal(retry.data.version, 1);
  assert.equal((await api(writer, path(waterfall), { ...winner, done: 'changed' })).data.error, 'checkpoint_id_conflict');
  assert.equal((await api(writer, path(waterfall), checkpoint())).data.error, 'memory_version_conflict');
  for (let i = 1; i <= 10; i++) assert.equal((await api(writer, path(waterfall), checkpoint(waterfall, i))).data.version, i + 1);
  const current = await api(reader, path(waterfall));
  assert.match(current.cache, /no-store/);
  assert.equal(current.data.entries.length, 10);
  assert.equal(current.data.entries.at(-1).version, 2);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM project_checkpoints').first()).n, 11);
  assert.equal((await api(reader, path(lyric))).data.version, 0);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM handoffs').first()).n, 0);
  assert.equal((await db.prepare("SELECT status FROM tasks WHERE id = 'task_impl_claim'").first()).status, 'Ready');
});

test('invalid input, cross-project payloads and secrets never reach memory', async t => {
  const { api, writer, reader, connector } = await lab(t);
  for (const invalid of [null, { done: '' }, { repo: lyric.repo }, { extra: 'x' }, { id: '../' }, { head: 'a' },
    { done: 'x'.repeat(601) }, { risk: 'Bearer fake' }, { decision: 'wf_live_dummy' }, { baseVersion: -1 }]) {
    const result = await api(writer, path(waterfall), invalid && { ...checkpoint(), ...invalid });
    assert.equal(result.status, 400);
    assert.ok(!JSON.stringify(result).includes('wf_live_dummy'));
  }
  assert.equal((await api(writer, path(waterfall), { done: 'a'.repeat(17000) })).status, 413);
  assert.equal((await api(reader, path(waterfall) + '?project=other')).status, 400);
  assert.equal((await api(writer, path(waterfall), {}, 'PATCH')).status, 405);
  assert.equal((await connector(waterfall, writer)).error, 'memory_read_identity_required');
  assert.equal((await connector(waterfall, old)).error, 'memory_read_identity_required');
  assert.equal((await connector(waterfall)).version, 0);
});

test('Codex snapshot A, B, unsent C → only B syncs, survives restart and restores via both clients', async t => {
  const { skill, connector, restart, api, writer } = await lab(t);
  const take = async done => (await skill('codex', 'checkpoint', 'waterfall', '--done', done, '--decision', '限定读取')).record;
  await take('A');
  const b = await take('B');
  await take('C');
  assert.equal((await connector(waterfall)).version, 0);
  const receipt = (await skill('codex', 'sync', 'waterfall', b.id)).receipt;
  assert.equal(receipt.version, 1);
  assert.equal(receipt.replay, false);
  assert.equal((await api(writer, path(lyric), checkpoint(lyric))).status, 200);
  await restart();
  assert.equal((await skill('codex', 'sync', 'waterfall', b.id)).receipt.replay, true);
  const shared = await connector(waterfall);
  assert.deepEqual(shared.entries.map(e => e.checkpoint), [b]);
  assert.equal((await connector(lyric)).entries[0].checkpoint.repo, lyric.repo);
  const restored = await skill('clean', 'resume', 'waterfall');
  assert.deepEqual(restored.history.recent[0].checkpoint, b);
  assert.equal(restored.history.recent[0].source, '共享');
  assert.equal((await skill('clean', 'resume', 'waterfall', '--quick')).history.recent[0].checkpoint.id, b.id);
  const local = await skill('codex', 'resume', 'waterfall');
  assert.equal(local.history.recent[0].checkpoint.done, 'C');
  assert.equal(local.history.recent[1].checkpoint.id, b.id);
  assert.match(report(local), /本机未同步/);
  assert.match(report(local, true), /共享 v1/);
});

test('server versions decide the next action even when the second device clock is behind', async t => {
  const { api, writer, connector, skill } = await lab(t);
  const older = { ...checkpoint(), createdAt: '2026-12-01T10:02:00.000Z', next: '发送发布通知' };
  const newer = { ...checkpoint(waterfall, 1), createdAt: '2026-12-01T10:01:00.000Z', next: '暂停发布，核对验收' };
  for (const record of [older, newer]) assert.equal((await api(writer, path(waterfall), record)).status, 200);
  assert.deepEqual((await connector(waterfall)).entries.map(e => e.version), [2, 1]);
  for (const row of [await skill('clean', 'resume', 'waterfall'),
    await skill('clean', 'resume', 'waterfall', '--quick'), await skill('clean', 'dashboard', 'waterfall', '--quick')]) {
    assert.deepEqual(row.history.recent.map(e => e.version), [2, 1]);
    assert.equal(row.history.latest.checkpoint.id, newer.id);
    assert.match(report(row), /暂停发布，核对验收/);
    assert.doesNotMatch(report(row, true), /发送发布通知/);
  }
});

test('verified receipts advance the next draft across restarts, replay cannot roll it back', async t => {
  const { skill, connector, restart, writer, api } = await lab(t);
  const take = async done => (await skill('local', 'checkpoint', 'waterfall', '--done', done)).record;
  const sync = async record => (await skill('local', 'sync', 'waterfall', record.id)).receipt;
  const quick = () => skill('local', 'resume', 'waterfall', '--quick');
  assert.equal((await skill('local', 'resume', 'waterfall')).memory.version, 0);
  const a = await take('A');
  assert.equal((await sync(a)).version, 1);
  await restart();
  assert.equal((await quick()).memory.version, 1);
  const b = await take('B');
  assert.equal(b.baseVersion, 1);
  assert.equal((await sync(b)).version, 2);
  assert.equal((await sync(a)).replay, true);
  const resumed = await quick();
  assert.equal(resumed.memory.version, 2);
  assert.deepEqual(resumed.history.recent.map(e => e.version), [2, 1]);
  assert.equal((await take('C')).baseVersion, 2);
  assert.deepEqual((await connector(waterfall)).entries.map(e => e.checkpoint.done), ['B', 'A']);
  assert.equal((await api(writer, path(waterfall), checkpoint(waterfall, 2))).status, 200);
  assert.equal((await skill('local', 'resume', 'waterfall', '--no-cache')).memory.version, 3);
  assert.equal((await quick()).memory.version, 2);
  assert.equal((await skill('local', 'resume', 'waterfall')).memory.version, 3);
  assert.equal((await sync(a)).version, 1);
  assert.equal((await quick()).memory.version, 3);
  assert.equal((await take('D')).baseVersion, 3);
});

test('a concurrent update keeps the original local draft and surfaces both next actions', async t => {
  const { skill, writer, api, connector } = await lab(t);
  const draft = await skill('local', 'checkpoint', 'waterfall', '--next', '本机复测');
  const other = { ...checkpoint(), next: '先修复线上回归' };
  assert.equal((await api(writer, path(waterfall), other)).status, 200);
  await assert.rejects(skill('local', 'sync', 'waterfall', draft.record.id), error =>
    JSON.parse(error.stdout)[0].failure.includes('共享版本已更新'));
  const resumed = await skill('local', 'resume', 'waterfall');
  assert.deepEqual(JSON.parse(await readFile(draft.path)), draft.record);
  assert.deepEqual(resumed.history.recent.map(e => e.checkpoint), [draft.record, other]);
  assert.match(report(resumed), /核对共享 v1/);
  assert.match(report(resumed, true), /本机复测/);
  assert.match(report(resumed, true), /先修复线上回归/);
  assert.deepEqual((await connector(waterfall)).entries.map(e => e.checkpoint), [other]);
});
