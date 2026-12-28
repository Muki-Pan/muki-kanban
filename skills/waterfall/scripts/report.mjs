import { owns } from './inspect.mjs';

const short = (text, max = 48) => text?.length > max ? text.slice(0, max - 1) + '…' : text;
const time = iso => new Date(iso).toLocaleString('sv-SE').slice(0, 16);
const state = pr => pr.mergeable === 'CONFLICTING' ? '冲突'
  : pr.review === 'CHANGES_REQUESTED' ? '待修改'
  : ({ SUCCESS: '检查通过', ERROR: '检查出错', FAILURE: '检查失败', PENDING: '检查中' }[pr.ci] || '检查未知');
const label = p => `#${p.number} ${p.draft ? '草稿·' : ''}${state(p)}`;

function nextStep(row) {
  const { local, remote, history, project } = row;
  if (local.error) return local.error;
  if (!local.branch || local.conflicts) return '先核对分支和冲突';
  if (row.checks?.warnings.length) return '先核对下方提醒';
  const own = remote?.prs.find(pr => owns(pr, project, local.branch));
  if (own && ['冲突', '待修改', '检查出错', '检查失败'].includes(state(own))) return '处理 ' + label(own);
  const current = history.recent[0];
  if (current && !current.version && current.checkpoint.baseVersion < row.memory?.version &&
      history.sampleCount !== row.memory.version) {
    return '先核对共享 v' + row.memory.version + ' 与本机交接的差异';
  }
  if (history.recent.length) return history.recent[0].checkpoint.next;
  if (local.files.length) return '核对未提交改动的范围';
  if (own) return (own.draft ? '补齐验收 ' : '核对评审 ') + '#' + own.number;
  if (remote?.issues.length) return '核对 Issue #' + remote.issues[0].number;
  if (remote?.total) return '核对 #' + remote.prs[0].number + ' 的工作树 ' + (local.worktrees[remote.prs[0].branch] || remote.prs[0].branch);
  return remote ? '确认下一项开发任务' : '刷新 GitHub 核对进度';
}

export function report(row, detail = false, includeSource = true) {
  const { project, local, remote, source, checks, history, memory, memoryWarning } = row;
  const branch = local.branch || 'HEAD 分离';
  const progress = local.error ? '本地未核实' :
    `${branch} · ${local.files.length ? local.files.length + ' 个文件有改动' : '干净'}`;
  const pr = remote ? [
    ...remote.prs.filter(p => owns(p, project, local.branch)),
    ...remote.prs.filter(p => !owns(p, project, local.branch)),
  ] : [];
  const tasks = remote ? (remote.issueCount ? ` · ${remote.issueCount} 个待办 Issue` : '') : ' · 待办未知';
  const summary = remote
    ? `${remote.total} 个 PR${pr.length ? '（' + pr.slice(0, 2).map(label).join('、') + (remote.total > 2 ? '…' : '') + '）' : ''}`
    : 'PR 未核实';
  const status = remote ? `${source} ${time(remote.checkedAt)}` : source;
  const checkpoint = history.recent[0]?.checkpoint;
  const onlySamples = memory?.version > 0 && history.sampleCount === memory.version;
  const shared = !memory ? '' : onlySamples ? ' · 共享仅有验收样本' : ' · 共享 v' + memory.version;
  const pending = checkpoint && memory && !history.recent[0].version;
  const activity = checkpoint?.done || (pr.length && !owns(pr[0], project, local.branch)
    ? '其他分支 #' + pr[0].number + ' ' + pr[0].title : local.commits?.[0]);
  const lines = [
    `${project.name} · ${progress} · ${summary}${tasks}${shared}${includeSource ? ' · ' + status : ''}`,
    `  ${pending ? '本机未同步 · ' : ''}${short(activity || '进度未核实', 48)} → ${short(nextStep(row))}`,
  ];
  if (memoryWarning) lines.push('  ' + memoryWarning);
  if (!detail) return lines.join('\n');
  if (checks) {
    lines.push(...checks.warnings.map(w => '⚠ ' + w));
    if (checks.outside?.length) lines.push('范围外 · ' + checks.outside.slice(0, 4).join('、') + (checks.outside.length > 4 ? '…' : ''));
    const sync = checks.sync;
    const comparison = sync && !sync.unknown ? `领先 ${sync.ahead} / 落后 ${sync.behind}` : '未核实';
    lines.push(`远程 · ${comparison} · 本分支 PR ${checks.ownership ? '#' + checks.ownership : '未确认'}`);
  }
  if (local.error) lines.push(local.error);
  else lines.push(`${local.root} · ${local.head.slice(0, 8)} · 上游 ${local.upstream || '未设置'}`);
  if (remote) {
    const first = remote.requested && checks && remote.requested.number === row.requestedPr ? remote.requested : pr[0];
    if (first) lines.push(`${owns(first, project, local.branch) ? '本分支' : '其他分支'} · ${label(first)} ${first.title}（${first.branch} → ${first.base}）`);
    if (remote.issues.length) lines.push('待办 · ' + remote.issues.map(i => '#' + i.number + ' ' + short(i.title, 26)).join('、'));
  }
  if (memory) lines.push('共享记忆 · v' + memory.version + (memory.fromReceipt ? ' · 同步回执 ' : ' · ') + time(memory.checkedAt));
  if (!checkpoint) lines.push(memory?.version > 10
    ? '本机和共享最近 10 条中未找到本分支交接，更早的记录尚未核实'
    : '本分支未找到开发交接');
  if (checkpoint && local.head !== checkpoint.head) lines.push('⚠ HEAD 已变化，核对上次验收后新增的提交');
  if (local.commits) lines.push('最近提交 · ' + local.commits.slice(0, 2).map(c => short(c, 64)).join(' / '));
  for (const [i, item] of history.recent.entries()) {
    const c = item.checkpoint;
    const source = item.version ? item.source + ' v' + item.version : memory ? '本机未同步' : item.source;
    lines.push(`${source} · ${time(c.createdAt)} · ${c.head.slice(0, 8)} · ${c.decision}`);
    if (!i) {
      const next = pending ? '本机下一步' : '下一步';
      lines.push(`完成 · ${c.done}\n验收 · ${c.acceptance}\n风险 · ${c.risk}\n${next} · ${c.next}`);
    } else if (pending && i === 1 && item.version) lines.push(`共享 v${item.version} 下一步 · ${c.next}`);
  }
  const other = history.other?.checkpoint;
  if (other) lines.push(`其他分支 ${other.branch} · ${short(other.decision)} · ${short(other.next)}`);
  return lines.join('\n');
}
