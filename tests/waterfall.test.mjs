import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { projects, validateCheckpoint } from '../skills/waterfall/scripts/contract.mjs';
import { githubRepo, inspectLocal, preflight } from '../skills/waterfall/scripts/inspect.mjs';
import { report } from '../skills/waterfall/scripts/report.mjs';

const [project] = projects;
const script = resolve('skills/waterfall/scripts/waterfall.mjs');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'wf-skill-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, 'state');
  const dir = join(root, project.dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', 'git@github.com:' + project.repo + '.git');
  writeFileSync(join(dir, 'old name'), 'a');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('switch', '-qc', 'feature');
  writeFileSync(join(dir, 'feature'), 'b');
  git('add', '.');
  git('commit', '-qm', 'work');
  const head = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/feature', head);
  git('branch', '-u', 'origin/feature');
  const live = { remoteHead: head, baseHead: base, base: 'main', related: [] };
  // No real GitHub or Worker traffic, including on machines with credentials.
  writeFileSync(join(root, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  const run = (...args) => {
    const result = spawnSync(process.execPath, [script, ...args, '--json'], { cwd: dir, encoding: 'utf8',
      env: { HOME: root, PATH: root + ':' + process.env.PATH, WATERFALL_HOME: state, WATERFALL_PROJECTS_DIR: root } });
    return { code: result.status, rows: JSON.parse(result.stdout || '[]'), stderr: result.stderr };
  };
  return { root, state, dir, git, base, head, live, run };
}

test('origin identity accepts GitHub SSH and HTTPS, rejects lookalikes and embedded credentials', () => {
  assert.equal(githubRepo('git@github.com:Me/Repo.git'), 'me/repo');
  assert.equal(githubRepo('https://github.com/Me/Repo'), 'me/repo');
  assert.equal(githubRepo('https://github.com.evil.test/Me/Repo'), undefined);
  assert.equal(githubRepo('https://user:secret@github.com/Me/Repo'), undefined);
});

test('preflight checks committed scope, staged rename, unstaged and untracked files without changing Git state', async t => {
  const { dir, git, live, head } = fixture(t);
  git('mv', 'old name', 'new name');
  writeFileSync(join(dir, 'feature'), 'edit');
  writeFileSync(join(dir, 'feature extra'), 'private work');
  const before = git('status', '--porcelain');
  const local = await inspectLocal(project, dir);
  const check = await preflight(project, local, live, { scope: ['feature'] });
  assert.deepEqual(check.outside.sort(), ['feature extra', 'new name', 'old name']);
  assert.deepEqual(check.sync, { ahead: 0, behind: 0 });
  assert.deepEqual(check.baseline, { ahead: 1, behind: 0 });
  assert.equal(git('status', '--porcelain'), before);
  assert.equal(git('rev-parse', 'HEAD'), head);
});

test('fresh branch and repo must both match PR, stale / foreign PR cannot certify work', async t => {
  const { dir, live, head, base } = fixture(t);
  const local = await inspectLocal(project, dir);
  const target = { number: 17, source: project.repo, branch: 'feature', head, baseHead: base, base: 'main', state: 'OPEN' };
  const check = requested => preflight(project, local, { ...live, requested }, { scope: ['feature'], pr: 17 });
  assert.deepEqual((await check(target)).warnings, []);
  for (const override of [{ source: 'fork/repo' }, { branch: 'other' }, { state: 'MERGED' }, { head: base }, { ci: 'FAILURE' }]) {
    assert.ok((await check({ ...target, ...override })).warnings.length);
  }
  assert.equal((await check({ ...target, source: 'fork/repo' })).ownership, null);
});

test('detached, wrong worktree, unknown base and divergent remote stay visible', async t => {
  const { dir, live, git, base, run } = fixture(t);
  git('switch', '-q', 'main');
  writeFileSync(join(dir, 'new'), 'other');
  git('add', '.');
  git('commit', '-qm', 'other change');
  const other = git('rev-parse', 'HEAD');
  git('switch', '-q', 'feature');
  const local = await inspectLocal(project, dir);
  const result = await preflight(project, local, { ...live, remoteHead: other, baseHead: '1'.repeat(40) });
  assert.deepEqual(result.sync, { ahead: 1, behind: 1 });
  assert.equal(result.baseline.unknown, true);
  git('checkout', '-q', '--detach', base);
  assert.equal((await inspectLocal(project, dir)).branch, null);
  assert.equal(run('checkpoint', 'waterfall').code, 1);
  git('remote', 'set-url', 'origin', 'https://github.com/wrong/repo');
  assert.ok((await inspectLocal(project, dir)).error);
});

test('dashboard and resume count the same files inside untracked directories', t => {
  const { dir, run } = fixture(t);
  writeFileSync(join(dir, 'feature'), 'changed');
  mkdirSync(join(dir, 'new folder', 'nested'), { recursive: true });
  writeFileSync(join(dir, 'new folder', 'a'), 'first');
  writeFileSync(join(dir, 'new folder', 'nested', 'b'), 'second');
  for (const command of ['dashboard', 'resume']) {
    const [row] = run(command, 'waterfall', '--quick').rows;
    assert.deepEqual(row.local.files.map(f => f.path).sort(), ['feature', 'new folder/a', 'new folder/nested/b']);
    assert.match(report(row, command === 'resume'), /3 个文件有改动/);
  }
});

test('dashboard degrades per project, caches retain timestamps, dev fails closed on stale data', t => {
  const { run, root, state } = fixture(t);
  const quick = run('dashboard', '--quick');
  assert.equal(quick.rows[0].remote, null);
  assert.ok(quick.rows[1].local.error);
  assert.ok(!readdirSync(root).includes('state'));
  mkdirSync(join(state, project.key), { recursive: true });
  const snapshot = { checkedAt: '2025-01-01T00:00:00.000Z', total: 0, prs: [], related: [] };
  writeFileSync(join(state, project.key, 'github.json'), JSON.stringify(snapshot));
  const failed = run('resume', 'waterfall', '--dev', '--scope', 'feature');
  assert.equal(failed.code, 2);
  assert.deepEqual(failed.rows[0].remote, snapshot);
  assert.equal(failed.rows[0].checks.sync, null);
  assert.ok(failed.rows[0].checks.warnings.length);
  const offline = run('resume', 'waterfall', '--dev', '--scope', 'player/', '--quick');
  assert.equal(offline.code, 2);
  assert.deepEqual(offline.rows[0].checks.missing, ['player']);
  assert.equal(offline.rows[0].checks.sync, null);
  assert.equal(offline.rows[0].checks.ownership, null);
});

test('the private pilot requires an explicit repository binding and the origin must match', t => {
  const { dir, state, run, git } = fixture(t);
  assert.equal(run('resume', 'lyric-pool', '--dev', '--quick', '--cwd', dir).code, 2);
  assert.equal(run('checkpoint', 'lyric-pool', '--cwd', dir).code, 1);
  const settings = join(state, 'lyric-pool');
  mkdirSync(settings, { recursive: true });
  const configure = repo => writeFileSync(join(settings, 'repo.json'), JSON.stringify({ repo }));
  configure(project.repo);
  assert.equal(run('checkpoint', 'lyric-pool', '--cwd', dir).code, 1);
  configure('example/private-pilot');
  assert.equal(run('checkpoint', 'lyric-pool', '--cwd', dir).code, 1);
  git('remote', 'set-url', 'origin', 'https://github.com/example/private-pilot.git');
  const saved = run('checkpoint', 'lyric-pool', '--cwd', dir, '--next', '继续复测').rows[0];
  assert.equal(saved.record.repo, 'example/private-pilot');
  const row = run('resume', 'lyric-pool', '--quick', '--cwd', dir).rows[0];
  assert.equal(row.history.recent[0].checkpoint.id, saved.record.id);
});

test('live read can skip cache writes and reports the requested PR even when it is not first', t => {
  const { run, root, head, base, state } = fixture(t);
  const pr = { number: 17, title: 'review', headRefName: 'feature', headRefOid: head, baseRefName: 'main',
    baseRef: { target: { oid: base } }, headRepository: { nameWithOwner: project.repo }, state: 'OPEN',
    commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] } };
  const repository = {
    nameWithOwner: project.repo, defaultBranchRef: { name: 'main', target: { oid: base } },
    remote: { target: { oid: head } }, requested: pr, related: { nodes: [pr] },
    open: { totalCount: 2, nodes: [{ ...pr, number: 18, headRefName: 'other' }, pr] },
    issues: { totalCount: 1, nodes: [{ number: 3, title: '验收' }] },
  };
  writeFileSync(join(root, 'gh'), "#!/bin/sh\ncat <<'JSON'\n" + JSON.stringify({ data: { repository } }) + '\nJSON\n');
  const live = run('resume', 'waterfall', '--pr', '17', '--scope', 'feature', '--no-cache');
  assert.equal(live.code, 0);
  assert.equal(live.rows[0].checks.ownership, 17);
  assert.equal(live.rows[0].remote.requested.ci, 'SUCCESS');
  assert.equal(live.rows[0].remote.issues[0].number, 3);
  assert.ok(!readdirSync(root).includes('state'));
  assert.equal(run('checkpoint', 'waterfall', '--quick').code, 1);
  assert.equal(run('sync', 'waterfall', 'anything', '--dry-run').code, 1);
  assert.ok(!readdirSync(root).includes('state'));
  mkdirSync(join(state, project.key), { recursive: true });
  const snapshot = { ...live.rows[0].remote, branch: 'other', related: [] };
  writeFileSync(join(state, project.key, 'github.json'), JSON.stringify(snapshot));
  assert.equal(run('checkpoint', 'waterfall', '--dry-run').rows[0].record.pr, 17);
  snapshot.prs[1].head = base;
  writeFileSync(join(state, project.key, 'github.json'), JSON.stringify(snapshot));
  assert.equal(run('checkpoint', 'waterfall', '--dry-run').rows[0].record.pr, null);
});

test('preview never saves, checkpoints survive restart, other branches are labelled and old decisions retained', t => {
  const { root, state, git, run } = fixture(t);
  assert.equal(run('checkpoint', 'waterfall', '--dry-run').rows[0].path, null);
  assert.equal(run('checkpoint', 'waterfall', '--done', 'Bearer fake').code, 1);
  assert.ok(!readdirSync(root).includes('state'));
  const first = run('checkpoint', 'waterfall', '--decision', '先做 Skill', '--next', '核对权限').rows[0];
  assert.equal(validateCheckpoint(project, first.record), null);
  assert.equal(statSync(first.path).mode & 0o777, 0o600);
  assert.equal(first.record.acceptance, '待验收');
  const second = run('checkpoint', 'waterfall', '--decision', '隔离只读权限').rows[0];
  const history = run('resume', 'waterfall', '--quick').rows[0].history;
  assert.deepEqual(history.recent.map(r => r.checkpoint), [second.record, first.record]);
  assert.equal(readdirSync(join(state, project.key)).length, 2);
  git('switch', '-q', 'main');
  const next = run('resume', 'waterfall', '--quick').rows[0].history;
  assert.equal(next.recent.length, 0);
  assert.equal(next.other.checkpoint.id, second.record.id);
  assert.deepEqual(JSON.parse(readFileSync(first.path)), first.record);
});

test('offline receipts outrank device time without a GET cache or edits to old drafts', t => {
  const { run, state } = fixture(t);
  const take = done => run('checkpoint', 'waterfall', '--done', done).rows[0];
  const old = take('unsent');
  old.record.createdAt = '2026-12-01T10:00:00.000Z';
  writeFileSync(old.path, JSON.stringify(old.record));
  for (const version of [1, 2]) {
    const { record, path } = take('v' + version);
    assert.equal(record.baseVersion, version - 1);
    record.createdAt = version === 1 ? '2026-12-01T10:02:00.000Z' : '2026-12-01T10:01:00.000Z';
    writeFileSync(path, JSON.stringify(record));
    writeFileSync(join(state, project.key, 'receipt-' + record.id + '.json'),
      JSON.stringify({ version, id: record.id, savedAt: new Date().toISOString() }));
  }
  const [row] = run('resume', 'waterfall', '--quick', '--no-cache').rows;
  assert.equal(row.memory.version, 2);
  assert.deepEqual(row.history.recent.map(e => e.checkpoint.done), ['v2', 'v1', 'unsent']);
  assert.match(report(row, true), /v2 · 同步回执/);
  assert.ok(!readdirSync(join(state, project.key)).includes('shared.json'));
  assert.deepEqual(JSON.parse(readFileSync(old.path)), old.record);
});
