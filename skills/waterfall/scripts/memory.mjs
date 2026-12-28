import { validateCheckpoint } from './contract.mjs';
import { readCheckpoint, save } from './history.mjs';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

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

const execute = promisify(execFile);
async function keychain({ service, account }) {
  const { stdout } = await execute('/usr/bin/security', [
    'find-generic-password', '-s', service, '-a', account, '-w',
  ], { timeout: 2000, maxBuffer: 4096 });
  return stdout.trim();
}

// The user's opt-in profile contains references only. Never mix a local test
// URL, another WATERFALL_HOME, or a partial environment with Keychain secrets.
export async function connection(operation, env = process.env, lookup = keychain) {
  if (!['read', 'append'].includes(operation)) throw new Error('未知记忆操作');
  const { WATERFALL_MEMORY_URL: base, WATERFALL_MEMORY_READ_TOKEN: reader, WATERFALL_MEMORY_APPEND_TOKEN: writer } = env;
  if (base !== undefined || reader !== undefined || writer !== undefined) {
    const token = operation === 'read' ? reader : writer;
    if (!base || !token) throw new Error('共享记忆未配置');
    if ((base !== preview && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(base)) || !/^[A-Za-z0-9_-]+$/.test(token)) {
      throw new Error('地址或凭证格式不符合共享记忆配置');
    }
    return { base, token };
  }
  if (env.WATERFALL_HOME) return null;
  let profile;
  try {
    profile = JSON.parse(await readFile(join(env.HOME || homedir(), '.waterfall', 'preview.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('无法读取本机 Preview 配置');
  }
  const item = profile?.[operation];
  if (!item && operation === 'append') throw new Error('Preview 当前只读，交接已保留在本机');
  if (typeof item?.service !== 'string' || typeof item?.account !== 'string' ||
      !/^Waterfall\.Preview\.[A-Za-z0-9._-]+$/.test(item.service) || !/^wf[\w-]{2,62}$/.test(item.account)) {
    throw new Error('Preview 钥匙串配置无效');
  }
  const token = await lookup(item).catch(() => null);
  if (typeof token !== 'string' || !/^wf_live_[A-Za-z0-9_-]+$/.test(token)) throw new Error('无法读取 Preview 钥匙串凭证');
  return { base: preview, token };
}

async function request(project, checkpoint) {
  const config = await connection(checkpoint ? 'append' : 'read');
  if (!config) {
    if (!checkpoint) return null;
    throw new Error('共享记忆未配置');
  }
  const { base, token } = config;
  let data;
  // Retry transient read failures once, within the live dashboard's budget.
  // A lost POST response needs reconciliation by ID before another write.
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    try {
      response = await fetch(`${base}/v1/projects/${project.id}/memory`, {
        method: checkpoint ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(checkpoint ? 5500 : 4000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: checkpoint ? JSON.stringify(checkpoint) : undefined,
      });
      if (!checkpoint && attempt === 0 && response.status >= 500) {
        await response.body?.cancel();
        continue;
      }
      data = await response.json();
    } catch {
      if (!checkpoint && attempt === 0 && (!response || response.ok)) continue;
      throw new Error(checkpoint ? '同步结果未知，保留原 ID 核实后重试' : '共享记忆读取失败');
    }
    if (!response.ok || data?.ok !== true || data.mock) {
      throw new Error(Object.hasOwn(errors, data?.error) ? errors[data.error] : '共享记忆服务不可用');
    }
    break;
  }
  if (data.projectId !== project.id || !Number.isSafeInteger(data.version) || data.version < 0) throw new Error('共享项目或版本不符');
  return data;
}

export async function refreshMemory(project, cached, cache = true) {
  try {
    const data = await request(project);
    if (!data) return { memory: cached, memoryWarning: cached ? '共享读取未配置，使用 ' + cached.checkedAt + ' 缓存' : undefined };
    if (!Array.isArray(data.entries) || data.entries.length !== Math.min(data.version, 10) ||
        data.entries.some((e, i) => e?.version !== data.version - i || validateCheckpoint(project, e.checkpoint) ||
          e.checkpoint.baseVersion !== e.version - 1 || typeof e.savedAt !== 'string' ||
          !Number.isFinite(Date.parse(e.savedAt)))) {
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
