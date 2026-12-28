import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { promisify } from 'node:util';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { sensitive } from './contract.mjs';

const execute = promisify(execFile);
const safe = text => sensitive.test(text) ? '[已隐藏敏感文本]' : text.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 160);

async function run(command, args, cwd, timeout) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' };
  for (const k of Object.keys(env)) {
    if (k.startsWith('WATERFALL_') || ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].includes(k)) delete env[k];
  }
  const { stdout } = await execute(command, args, { cwd, timeout, env, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

const git = (cwd, ...args) => run('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], cwd, 1800);
const lines = text => text.split('\0').filter(Boolean);

export function githubRepo(url) {
  return url.trim().match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i)?.[1]?.toLowerCase();
}

async function origin(dir) {
  return githubRepo(await git(dir, 'remote', 'get-url', 'origin').catch(() => ''));
}

export async function selectDir(project, override) {
  if (override) return override;
  if (await origin(process.cwd()) === project.repo.toLowerCase()) return process.cwd();
  return join(process.env.WATERFALL_PROJECTS_DIR || join(homedir(), 'Projects'), project.dir);
}

export async function inspectLocal(project, dir) {
  const root = (await git(dir, 'rev-parse', '--show-toplevel').catch(() => '')).trim();
  if (!root) return { error: '找不到本地仓库，指定 --cwd 核对路径' };
  if (await origin(root) !== project.repo.toLowerCase()) return { error: 'origin 与指定项目不符，请核对工作树' };
  const [raw, log, trees] = await Promise.all([
    git(root, 'status', '--porcelain=v2', '--branch', '-z', '--no-renames', '-uall'),
    git(root, 'log', '-3', '--format=%h %s'),
    git(root, 'worktree', 'list', '--porcelain', '-z'),
  ]);
  const rows = lines(raw);
  const get = key => rows.find(r => r.startsWith('# branch.' + key + ' '))?.slice(key.length + 10);
  const files = rows.filter(r => !r.startsWith('#')).map(row => ({
    status: row[0] === '?' ? '?' : row.split(' ')[1],
    path: row.split(' ').slice(row[0] === '?' ? 1 : row[0] === 'u' ? 10 : 8).join(' '),
  }));
  const worktrees = {};
  let worktree;
  for (const entry of lines(trees)) {
    if (entry.startsWith('worktree ')) worktree = basename(entry.slice(9));
    if (entry.startsWith('branch refs/heads/')) worktrees[entry.slice(18)] = worktree;
  }
  const branch = get('head');
  return {
    root, branch: branch === '(detached)' ? null : branch, head: get('oid'), upstream: get('upstream') || null,
    files, commits: log.trim().split('\n').map(safe), worktrees,
    conflicts: rows.some(row => row.startsWith('u ')),
  };
}

const query = `query($owner:String!, $name:String!, $branch:String!, $ref:String!, $number:Int!, $byNumber:Boolean!) {
  repository(owner:$owner, name:$name) {
    nameWithOwner
    defaultBranchRef { name target { oid } }
    remote:ref(qualifiedName:$ref) { target { oid } }
    open:pullRequests(first:12, states:OPEN, orderBy:{field:UPDATED_AT,direction:DESC}) {
      totalCount nodes { ...pr }
    }
    related:pullRequests(first:5, headRefName:$branch, orderBy:{field:UPDATED_AT,direction:DESC}) {
      nodes { ...pr }
    }
    requested:pullRequest(number:$number) @include(if:$byNumber) { ...pr }
    issues(first:3, states:OPEN, orderBy:{field:UPDATED_AT,direction:DESC}) { totalCount nodes { number title } }
  }
}
fragment pr on PullRequest {
  number title state isDraft headRefName headRefOid baseRefName baseRefOid
  headRepository { nameWithOwner } baseRef { target { oid } } reviewDecision mergeable
  commits(last:1) { nodes { commit { statusCheckRollup { state } } } }
}`;

export async function inspectRemote(project, branch, number) {
  const [owner, name] = project.repo.split('/');
  const head = branch || 'HEAD';
  const stdout = await run('gh', ['api', 'graphql', '--hostname', 'github.com',
    '-f', 'query=' + query, '-f', 'owner=' + owner, '-f', 'name=' + name, '-f', 'branch=' + head,
    '-f', 'ref=refs/heads/' + head, '-F', 'number=' + (number || 1), '-F', 'byNumber=' + Boolean(number)],
  undefined, 12500);
  const { data, errors } = JSON.parse(stdout);
  const repo = data?.repository;
  if (errors?.some(e => e.path?.[1] !== 'requested' || e.type !== 'NOT_FOUND') ||
      repo?.nameWithOwner?.toLowerCase() !== project.repo.toLowerCase() || !repo.defaultBranchRef) {
    throw new Error('GitHub 数据不完整');
  }
  const normalize = pr => ({
    number: pr.number, title: safe(pr.title), state: pr.state, draft: pr.isDraft, branch: pr.headRefName,
    head: pr.headRefOid, source: pr.headRepository?.nameWithOwner, base: pr.baseRefName, baseHead: pr.baseRef?.target.oid,
    ci: pr.commits.nodes[0]?.commit.statusCheckRollup?.state || 'UNKNOWN',
    review: pr.reviewDecision, mergeable: pr.mergeable,
  });
  return {
    checkedAt: new Date().toISOString(), branch, repo: project.repo,
    base: repo.defaultBranchRef.name, baseHead: repo.defaultBranchRef.target.oid,
    remoteHead: repo.remote?.target.oid || null, total: repo.open.totalCount, prs: repo.open.nodes.map(normalize),
    related: repo.related.nodes.map(normalize), requested: repo.requested ? normalize(repo.requested) : null,
    issueCount: repo.issues.totalCount, issues: repo.issues.nodes.map(i => ({ number: i.number, title: safe(i.title) })),
  };
}

export function owns(pr, project, branch) {
  return Boolean(pr && branch && pr.branch === branch && pr.source?.toLowerCase() === project.repo.toLowerCase());
}

async function compare(root, head, remote) {
  if (!remote) return null;
  if (head === remote) return { ahead: 0, behind: 0 };
  if (!await git(root, 'merge-base', head, remote).catch(() => '')) return { unknown: true };
  const counts = await git(root, 'rev-list', '--left-right', '--count', head + '...' + remote).catch(() => '');
  if (!counts) return { unknown: true };
  const [ahead, behind] = counts.trim().split(/\s+/).map(Number);
  return { ahead, behind };
}

export async function preflight(project, local, live, { pr, scope = [], branch } = {}) {
  const warnings = [];
  if (local.error) return { warnings: [local.error] };
  const current = local.branch;
  if (!current) warnings.push('HEAD 已分离，先确认目标分支');
  if (branch && current !== branch) warnings.push('目标分支为 ' + branch + '，请核对工作树');
  if (current === (live?.base || 'main')) warnings.push('当前位于默认分支，核对是否需要独立分支');
  if (local.conflicts) warnings.push('工作区有未解决冲突');
  if (local.files.length) warnings.push(`有 ${local.files.length} 个文件未提交，先区分已有工作`);
  if (current && !local.upstream && (!live || live.remoteHead)) warnings.push('未设上游，核对是否为新分支');
  if (local.upstream && local.upstream !== 'origin/' + current) warnings.push('上游与当前分支不同，请核对推送目标');
  if (!live) warnings.push('GitHub 未核实，分支同步与 PR 归属未知');
  const matching = live?.related.filter(p => owns(p, project, current)) || [];
  const open = matching.filter(p => p.state === 'OPEN');
  const target = pr ? live?.requested : open.length === 1 ? open[0] : null;
  const mine = owns(target, project, current);
  if (pr && live && !mine) {
    const other = target?.source === project.repo && local.worktrees[target.branch];
    warnings.unshift(`#${pr} ${target ? '属于 ' + (target.source || '未知仓库') + '@' + target.branch : '未找到'}${other ? '（工作树 ' + other + '）' : ''}，请核对目标`);
  }
  if (open.length > 1 && !pr) warnings.push('当前分支有多个 PR，指定 --pr');
  if (!pr && !open.length && matching.length) warnings.push(`此前 #${matching[0].number} 已${matching[0].state === 'MERGED' ? '合并' : '关闭'}，核对新工作范围`);
  if (mine && target.state !== 'OPEN') warnings.push('目标 PR 已合并或关闭');
  if (mine && target.head !== local.head) warnings.push('本地 HEAD 与 PR 提交不同');
  if (mine && target.base !== live.base) warnings.push('PR 目标为 ' + target.base + '，请核对基线');
  if (mine && target.mergeable === 'CONFLICTING') warnings.push('PR 存在合并冲突');
  if (mine && ['ERROR', 'FAILURE'].includes(target.ci)) warnings.push('PR 检查失败');
  if (mine && target.review === 'CHANGES_REQUESTED') warnings.push('PR 有修改请求');
  if (current && live && !live.remoteHead) {
    warnings.push(local.upstream ? '远程没有同名分支，请核对上游' : '未设上游，远程无同名分支，核对是否为新分支');
  }
  const base = mine ? target.baseHead : live?.baseHead;
  const [sync, baseline] = await Promise.all([
    compare(local.root, local.head, live?.remoteHead), compare(local.root, local.head, base),
  ]);
  if (sync?.unknown || baseline?.unknown) warnings.push('本地缺少提交或共同祖先，核对浅克隆和远程引用');
  if (sync?.behind) warnings.push(`同名远程领先 ${sync.behind} 个提交${sync.ahead ? '，已分叉' : ''}`);
  if (baseline?.behind) warnings.push(`落后目标基线 ${baseline.behind} 个提交`);
  const diff = base && await git(local.root, 'diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', base + '...' + local.head).catch(() => null);
  const paths = new Set([...local.files.map(f => f.path), ...lines(diff || '')]);
  if (diff == null) warnings.push('无法核实分支已提交的改动范围');
  if (!scope.length) warnings.push('未限定路径，请核对任务范围');
  const missing = [];
  for (const path of scope) {
    try { await access(join(local.root, path)); }
    catch { missing.push(path); }
  }
  if (missing.length) warnings.push('工作树中未找到 ' + missing.slice(0, 3).join('、') + '，核对是否计划新建');
  const outside = scope.length ? [...paths].filter(p => !scope.some(s => p === s || p.startsWith(s + '/'))) : [];
  if (outside.length) warnings.push(`${outside.length} 项超出范围，保留并核对归属`);
  return { warnings, sync, baseline, outside, missing, paths: [...paths], ownership: mine && target.state === 'OPEN' ? target.number : null };
}
