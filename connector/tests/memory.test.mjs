import test from 'node:test';
import assert from 'node:assert/strict';
import { PREVIEW_ORIGIN, withProjectMemory } from '../lib/project-memory.mjs';

const legacy = ['get_me', 'list_tasks', 'get_task_context'];
const handleMcp = withProjectMemory(async (request, taskEnv) => {
  assert.equal(taskEnv.WATERFALL_MEMORY_READ_TOKEN, undefined);
  assert.equal(taskEnv.WATERFALL_LYRIC_POOL_REPO, undefined);
  const { method, params, id } = await request.json();
  if (method === 'tools/list') return Response.json({ jsonrpc: '2.0', id, result: { tools: legacy.map(name => ({ name })) } });
  assert.ok(legacy.includes(params.name));
  return Response.json({ jsonrpc: '2.0', id, result: { origin: 'legacy', name: params.name } });
});

const projectId = 'proj_waterfall_v3';
const scope = 'memory:read:' + projectId;
const reader = 'test_readonly_memory';
const env = { WATERFALL_API_BASE: PREVIEW_ORIGIN, WATERFALL_READONLY_TOKEN: 'tasks_only', WATERFALL_MEMORY_READ_TOKEN: reader };

async function rpc(method, args, values, fetchImpl) {
  const request = new Request('https://connector.test/mcp', { method: 'POST', body: JSON.stringify({
    jsonrpc: '2.0', id: 1, method, params: { name: 'get_project_memory', arguments: args },
  }) });
  return (await (await handleMcp(request, values, { fetchImpl })).json()).result;
}

test('memory discovery is opt-in and cannot downgrade to legacy task credentials', async () => {
  let calls = 0;
  const fail = () => { calls++; throw new Error('must not request'); };
  const tools = (await rpc('tools/list', {}, env, fail)).tools;
  assert.equal(tools.length, 4);
  assert.equal(tools.at(-1).name, 'get_project_memory');
  assert.equal(tools.at(-1).annotations.readOnlyHint, true);
  const disabled = { ...env, WATERFALL_MEMORY_READ_TOKEN: undefined };
  assert.equal((await rpc('tools/list', {}, disabled, fail)).tools.length, 3);
  assert.equal((await rpc('tools/call', { projectId }, disabled, fail)).structuredContent.error, 'config_missing');
  for (const args of [{}, { projectId: '..' }, { projectId: 'proj_other' }, { projectId, url: PREVIEW_ORIGIN }]) {
    assert.equal((await rpc('tools/call', args, env, fail)).structuredContent.error, 'invalid_arguments');
  }
  assert.deepEqual(tools.at(-1).inputSchema.properties.projectId.enum, [projectId]);
  for (const bad of [{ WATERFALL_API_BASE: 'https://example.invalid' }, { WATERFALL_MEMORY_READ_TOKEN: 'bad\ntoken' }]) {
    assert.equal((await rpc('tools/call', { projectId }, { ...env, ...bad }, fail)).structuredContent.error, 'config_invalid');
  }
  assert.equal(calls, 0);
});

test('only the new tool uses memory credentials and the private pilot needs explicit configuration', async () => {
  for (const name of legacy) {
    const request = new Request('https://connector.test/mcp', { method: 'POST', body: JSON.stringify({
      jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name },
    }) });
    const response = await handleMcp(request, env, { fetchImpl: () => assert.fail('unexpected memory read') });
    assert.deepEqual((await response.json()).result, { origin: 'legacy', name });
  }
  const settings = { ...env, WATERFALL_LYRIC_POOL_REPO: 'example/private-pilot' };
  const list = await rpc('tools/list', {}, settings);
  assert.deepEqual(list.tools.at(-1).inputSchema.properties.projectId.enum, [projectId, 'proj_lyric_pool']);
  assert.ok(!JSON.stringify(list).includes('example/private-pilot'));
});

test('credential with extra privileges is rejected before reading memory', async () => {
  for (const scopes of [[scope, 'tasks:read'], [scope, scope], [scope, 'memory:append:' + projectId], ['memory:read:proj_lyric_pool']]) {
    let count = 0;
    const result = await rpc('tools/call', { projectId }, env, async url => {
      assert.equal(url, PREVIEW_ORIGIN + '/v1/me');
      count++;
      return Response.json({ actor: { kind: 'agent', auth: 'agent_credential', scopes } });
    });
    assert.equal(count, 1);
    assert.equal(result.structuredContent.error, 'memory_read_identity_required');
  }
});

test('misrouted responses, unexpected data and redirects cannot appear as project history', async () => {
  for (const upstream of [
    () => Response.json({ ok: true, projectId: 'proj_lyric_pool', version: 0, entries: [] }),
    () => Response.json({ ok: true, projectId, version: 1, entries: [] }),
    () => new Response(null, { status: 302, headers: { Location: 'https://example.invalid' } }),
  ]) {
    const result = await rpc('tools/call', { projectId }, env, async (url, options) => {
      assert.equal(options.headers.get('Authorization'), 'Bearer ' + reader);
      assert.equal(options.redirect, 'manual');
      return url.endsWith('/v1/me') ?
        Response.json({ actor: { kind: 'agent', auth: 'agent_credential', scopes: [scope] } }) : upstream();
    });
    assert.equal(result.isError, true);
    assert.ok(!JSON.stringify(result).includes(reader));
  }
});
