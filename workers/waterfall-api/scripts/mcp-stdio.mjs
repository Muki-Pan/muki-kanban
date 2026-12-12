#!/usr/bin/env node
/**
 * Optional local MCP stdio adapter → Preview/local REST (same tools as /mcp).
 * Env: WATERFALL_API_URL, WATERFALL_AGENT_TOKEN (never commit real tokens).
 */
import readline from 'node:readline';

const baseUrl = (process.env.WATERFALL_API_URL || 'http://127.0.0.1:8788').replace(/\/$/, '');
const token = process.env.WATERFALL_AGENT_TOKEN;
if (!token) {
  console.error('WATERFALL_AGENT_TOKEN is required');
  process.exit(1);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function mcpRpc(method, params, id = 1) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  return res.json();
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'waterfall-mcp-stdio', version: '0.2.0' },
      },
    });
  }
  if (method === 'notifications/initialized' || method === 'initialized') return;
  if (method === 'tools/list' || method === 'tools/call') {
    const remote = await mcpRpc(method, params, id ?? 1);
    return send(remote);
  }
  if (id !== undefined) {
    return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  handle(msg).catch((err) => {
    if (msg.id !== undefined) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: String(err.message || err) } });
    }
  });
});
