import { validateCheckpoint } from './contract.mjs';
import { readCheckpoint, save } from './history.mjs';

const preview = 'https://waterfall-v3-preview.ezelxixineight.workers.dev';
const errors = {
  forbidden_scope: '没有该项目的记忆权限',
  unauthorized: '凭证不可用',
  credential_revoked: '凭证已撤销',
  project_not_found: '未配置此项目',
  memory_version_conflict: '共享版本已更新，先恢复项目核对差异',
  checkpoint_id_conflict: '记录 ID 已被其他内容占用',
  invalid_checkpoint: '交接格式无效',
};

async function request(project, checkpoint) {
  const base = process.env.WATERFALL_MEMORY_URL;
  const token = checkpoint ? process.env.WATERFALL_MEMORY_APPEND_TOKEN : process.env.WATERFALL_MEMORY_READ_TOKEN;
  if (!base || !token) throw new Error('共享记忆未配置');
  if ((base !== preview && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(base)) || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('地址或凭证格式不符合共享记忆配置');
  }
  let response, data;
  try {
    response = await fetch(`${base}/v1/projects/${project.id}/memory`, {
      method: checkpoint ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(5500),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: checkpoint ? JSON.stringify(checkpoint) : undefined,
    });
    data = await response.json();
  } catch {
    throw new Error(checkpoint ? '同步结果未知，保留原 ID 核实后重试' : '共享记忆读取失败');
  }
  if (!response.ok || data?.ok !== true) {
    throw new Error(Object.hasOwn(errors, data?.error) ? errors[data.error] : '共享记忆服务不可用');
  }
  if (data.projectId !== project.id || !Number.isSafeInteger(data.version) || data.version < 0) throw new Error('共享项目或版本不符');
  return data;
}

export async function refreshMemory(project, cached, cache = true) {
  if (!process.env.WATERFALL_MEMORY_URL && !process.env.WATERFALL_MEMORY_READ_TOKEN) return { memory: cached };
  try {
    const data = await request(project);
    if (!Array.isArray(data.entries) || data.entries.length !== Math.min(data.version, 10) ||
        data.entries.some((e, i) => e?.version !== data.version - i || validateCheckpoint(project, e.checkpoint) ||
          e.checkpoint.baseVersion !== e.version - 1)) {
      throw new Error('共享记录校验失败');
    }
    if (data.version < cached?.version) throw new Error('共享版本低于本机已确认版本，请核对目标环境');
    const memory = { ...data, checkedAt: new Date().toISOString() };
    if (cache) await save(project, 'shared', memory);
    return { memory };
  } catch (error) {
    return { memory: cached, memoryWarning: error.message + (cached ? '，使用 ' + cached.checkedAt + ' 缓存' : '，仅本机记录') };
  }
}

export async function sync(project, id) {
  const record = await readCheckpoint(project, id);
  const receipt = await request(project, record);
  if (receipt.id !== id || receipt.version !== record.baseVersion + 1 || !Number.isFinite(Date.parse(receipt.savedAt))) {
    throw new Error('共享回执不符，请核实原 ID');
  }
  const ack = { id, version: receipt.version, savedAt: receipt.savedAt, replay: receipt.replay };
  try {
    await save(project, 'receipt-' + id, ack);
  } catch {
    throw new Error('已共享 v' + ack.version + '，本机回执保存失败，请按原 ID 核实');
  }
  return ack;
}
