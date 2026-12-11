#!/usr/bin/env node
'use strict';

/**
 * Minimal MCP stdio adapter (JSON-RPC over newline-delimited messages).
 * No npm deps — enough to prove Cursor-style tool loop against the spike REST API.
 *
 * Env:
 *   WATERFALL_API_URL   default http://127.0.0.1:8788
 *   WATERFALL_AGENT_TOKEN  required
 */

const readline = require('readline');
const { createMcpToolRuntime, TOOL_DEFS } = require('./mcp-client');

const baseUrl = process.env.WATERFALL_API_URL || 'http://127.0.0.1:8788';
const token = process.env.WATERFALL_AGENT_TOKEN;
if (!token) {
  console.error('WATERFALL_AGENT_TOKEN is required');
  process.exit(1);
}

const tools = createMcpToolRuntime({ baseUrl, token });

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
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
        serverInfo: { name: 'waterfall-connectivity-spike', version: '0.1.0' },
      },
    });
  }
  if (method === 'notifications/initialized' || method === 'initialized') {
    return;
  }
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOL_DEFS } });
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    if (!tools[name]) {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `unknown_tool:${name}` }],
        },
      });
    }
    try {
      const result = await tools[name](args);
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result) }],
        },
      });
    } catch (err) {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: err.message, status: err.status, data: err.data }),
            },
          ],
        },
      });
    }
  }
  if (id !== undefined) {
    return send({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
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
