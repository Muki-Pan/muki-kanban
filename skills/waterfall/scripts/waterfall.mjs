#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { projects, bindRepo } from './contract.mjs';
import { inspectLocal, inspectRemote, selectDir, preflight } from './inspect.mjs';
import { read, save, draft, loadHistory, history } from './history.mjs';
import { report } from './report.mjs';
import { refreshMemory, sync } from './memory.mjs';

const usage = `waterfall dashboard [waterfall|lyric-pool] [--quick | --live]
waterfall resume <project> [--dev --scope <path> ... --branch <name> --pr <number>]
只读查询选项  --no-cache 禁止写入本机缓存
waterfall checkpoint <project> [--done ... --decision ... --acceptance ... --risk ... --next ...] [--dry-run]
waterfall sync <project> <checkpoint-id>
通用选项  --json   --cwd <worktree>`;

function parse() {
  const { positionals: [command, key, ...extra], values } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(['dev', 'quick', 'live', 'json', 'no-cache', 'dry-run', 'help'].map(k => [k, { type: 'boolean' }])),
      ...Object.fromEntries(['branch', 'pr', 'cwd', 'done', 'decision', 'acceptance', 'next', 'risk'].map(k => [k, { type: 'string' }])),
      scope: { type: 'string', multiple: true },
    },
  });
  if (values.help) return {};
  const selected = projects.filter(p => p.key === key || (!key && command === 'dashboard'));
  const allowed = {
    dashboard: ['cwd', 'quick', 'live', 'no-cache'],
    resume: ['cwd', 'quick', 'dev', 'scope', 'pr', 'branch', 'no-cache'],
    checkpoint: ['cwd', 'done', 'decision', 'acceptance', 'next', 'risk', 'dry-run'],
    sync: [],
  };
  if (!selected.length || !Object.hasOwn(allowed, command) ||
      Object.keys(values).some(k => k !== 'json' && !allowed[command].includes(k)) ||
      extra.length !== (command === 'sync' ? 1 : 0) || (!key && values.cwd) ||
      (values.quick && values.live)) throw new Error(usage);
  if (command === 'sync') return { command, selected, options: { ...values, id: extra[0] } };
  if (values.scope || values.pr || values.branch) values.dev = true;
  if (values.pr !== undefined) {
    if (!/^[1-9]\d{0,8}$/.test(values.pr)) throw new Error('PR 编号无效');
    values.pr = Number(values.pr);
  }
  values.scope = (values.scope || []).map(s => s.replace(/\/+$/, ''));
  if (values.scope.some(s => s.split('/').some(p => !p || p === '..' || p === '.'))) throw new Error('范围应为仓库相对路径');
  return { command, selected, options: values };
}

async function inspect(project, options, command) {
  if (!project.repo) {
    project = bindRepo(project, process.env.WATERFALL_LYRIC_POOL_REPO ?? (await read(project, 'repo'))?.repo);
    if (!project.repo) {
      const error = '先核对 Lyric Pool 仓库配置 WATERFALL_LYRIC_POOL_REPO';
      if (command === 'checkpoint' || command === 'sync') throw new Error(error);
      return { project, local: { error }, source: '未配置', history: { recent: [] },
        checks: options.dev ? { warnings: [error] } : null };
    }
  }
  if (command === 'sync') return { receipt: await sync(project, options.id) };
  const dir = await selectDir(project, options.cwd);
  const local = await inspectLocal(project, dir)
    .catch(() => ({ error: '本地 Git 检查未完成，请核对仓库与权限' }));
  const cached = await read(project, 'github');
  const { local: records, memory: known } = await loadHistory(project);
  if (command === 'checkpoint') {
    const record = draft(project, local, cached, known, options);
    const path = options['dry-run'] ? null : await save(project, record.id, record);
    return { record, path };
  }
  let live = null;
  let memory = known;
  let memoryWarning;
  if (!options.quick) {
    [live, { memory, memoryWarning }] = await Promise.all([
      inspectRemote(project, local.branch, options.pr).catch(() => null),
      refreshMemory(project, known, !options['no-cache']),
    ]);
    if (live && !options['no-cache']) await save(project, 'github', live);
  }
  const source = live ? '实时' : options.quick ? (cached ? '缓存' : '本地快照') :
    (cached ? '刷新失败，缓存' : 'GitHub 不可用');
  const checks = options.dev ? await preflight(project, local, live, options) : null;
  return { project, local, source, remote: live || cached, requestedPr: options.pr, checks, memory, memoryWarning,
    history: history(records, local.branch, memory) };
}

async function main() {
  const { command, selected, options } = parse();
  if (!command) return console.log(usage);
  const collect = flags => Promise.all(selected.map(async project => {
    try { return await inspect(project, flags, command); }
    catch (error) { return { failure: project.name + ' · ' + error.message }; }
  }));
  const snapshots = new Map();
  if (command === 'dashboard' && !options.json && !options.quick && !options.live) {
    for (const row of await collect({ ...options, quick: true })) {
      if (row.failure) continue;
      snapshots.set(row.project.key, report(row, false, false));
      console.log(report(row));
    }
  }
  const rows = await collect(options);
  if (rows.some(r => r.failure)) process.exitCode = 1;
  else if (options.dev && rows[0].checks.warnings.length) process.exitCode = 2;
  if (options.json) return console.log(JSON.stringify(rows, null, 2));
  const unchanged = [];
  for (const row of rows) {
    if (row.failure) console.error(row.failure);
    else if (command === 'checkpoint') console.log(row.path ? '已保存到本机 · ' + row.path : '仅预览，未保存', '\n' + JSON.stringify(row.record, null, 2));
    else if (command === 'sync') console.log('已共享 · v' + row.receipt.version + ' · ' + row.receipt.id);
    else if (row.source === '实时' && snapshots.get(row.project.key) === report(row, false, false)) unchanged.push(row.project.name);
    else console.log(report(row, command === 'resume'));
  }
  if (unchanged.length) console.log(unchanged.join('、') + ' 实时核对完成，概要无变化');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
