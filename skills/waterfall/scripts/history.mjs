import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { validateCheckpoint, validId } from './contract.mjs';
import { owns } from './inspect.mjs';

const dir = project => join(process.env.WATERFALL_HOME || join(homedir(), '.waterfall'), project.key);

export async function read(project, name) {
  try {
    return JSON.parse(await readFile(join(dir(project), name + '.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`${project.name} 的 ${name} 记录无法读取，原文件已保留`);
  }
}

export async function save(project, name, data) {
  await mkdir(dir(project), { recursive: true, mode: 0o700 });
  const path = join(dir(project), name + '.json');
  const tmp = path + '.' + randomUUID() + '.tmp';
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  await rename(tmp, path);
  return path;
}

export async function readCheckpoint(project, id) {
  if (!validId(id)) throw new Error('需提供交接记录的完整 ID');
  const record = await read(project, id);
  if (record?.id !== id || validateCheckpoint(project, record)) throw new Error('交接记录缺失或无效，未同步');
  return record;
}

const byVersion = (a, b) => b.version - a.version;
const sample = c => c.risk === '测试记录，不代表产品开发进展' && c.done.startsWith('Preview 跨端验收样本 ');

export async function loadHistory(project) {
  const shared = await read(project, 'shared');
  const files = await readdir(dir(project)).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const local = [];
  const names = new Set(files);
  for (const name of files) {
    if (!name.endsWith('.json') || !validId(name.slice(0, -5))) continue;
    const checkpoint = await readCheckpoint(project, name.slice(0, -5));
    const namePrefix = 'receipt-' + checkpoint.id;
    const receipt = names.has(namePrefix + '.json') ? await read(project, namePrefix) : null;
    if (receipt && (receipt.id !== checkpoint.id || !Number.isSafeInteger(receipt.version) ||
        receipt.version !== checkpoint.baseVersion + 1 || !Number.isFinite(Date.parse(receipt.savedAt)))) {
      throw new Error('本机同步回执与交接不符，请核对原 ID');
    }
    local.push(receipt
      ? { checkpoint, source: '本机已同步', version: receipt.version, savedAt: receipt.savedAt }
      : { checkpoint, source: '本机' });
  }

  // A verified per-ID receipt can be newer than the last GET. Derive the
  // highest known version without rewriting a draft or racing a later GET.
  const updates = local.filter(row => row.version > (shared?.version ?? 0)).sort(byVersion);
  if (!updates.length) return { local, memory: shared };
  const entries = updates.map(({ checkpoint, version, savedAt }) => ({ checkpoint, version, savedAt }));
  return { local, memory: {
    projectId: project.id, version: updates[0].version, checkedAt: updates[0].savedAt, fromReceipt: true,
    entries: [...entries, ...(shared?.entries || [])].slice(0, 10),
  } };
}

export function history(local, branch, memory, limit = 3) {
  const confirmed = new Map();
  const samples = new Set();
  for (const { checkpoint, version, savedAt } of memory?.entries || []) {
    if (sample(checkpoint)) {
      samples.add(checkpoint.id);
      continue;
    }
    confirmed.set(checkpoint.id, { checkpoint, version, savedAt, source: '共享' });
  }
  // Compare device timestamps only within this machine. Keep its latest
  // unfinished record per branch visible alongside the latest server decision.
  const pending = [], older = [];
  const seen = new Set();
  for (const row of local.sort((a, b) => b.checkpoint.createdAt.localeCompare(a.checkpoint.createdAt))) {
    const { id, branch } = row.checkpoint;
    if (sample(row.checkpoint) || samples.has(id)) continue;
    if (row.version) confirmed.set(id, row);
    else if (!confirmed.has(id)) (seen.has(branch) ? older : pending).push(row);
    seen.add(branch);
  }
  const sorted = [...pending, ...[...confirmed.values()].sort(byVersion), ...older];
  const same = sorted.filter(row => row.checkpoint.branch === branch);
  const other = sorted.find(row => row.checkpoint.branch !== branch);
  return { recent: same.slice(0, limit), other, latest: sorted[0], sampleCount: samples.size };
}

export function draft(project, local, snapshot, shared, options) {
  if (local.error || !local.branch) throw new Error(local.error || 'HEAD 已分离，确认目标分支后再记录');
  // Another worktree may have refreshed this project's dashboard most recently.
  const prs = [...(snapshot?.prs || []), ...(snapshot?.related || [])];
  const match = [...new Map(prs.filter(pr => pr.state === 'OPEN' && owns(pr, project, local.branch))
    .map(pr => [pr.number, pr])).values()];
  const checkpoint = {
    id: randomUUID(), repo: project.repo, branch: local.branch, head: local.head,
    pr: match.length === 1 && match[0].head === local.head ? match[0].number : null,
    createdAt: new Date().toISOString(), baseVersion: shared?.version || 0,
    done: options.done || (local.files.length ? `工作区有 ${local.files.length} 个文件未提交，待核对成果` : '最近提交 · ' + local.commits[0]),
    decision: options.decision || '未记录新决策',
    acceptance: options.acceptance || '待验收',
    next: options.next || '核对改动与验收结果',
    risk: options.risk || (local.files.length ? '存在未提交改动' : '未记录风险'),
  };
  const field = validateCheckpoint(project, checkpoint);
  if (field) throw new Error('交接未保存，请检查字段长度、格式和敏感信息 · ' + field);
  return checkpoint;
}
