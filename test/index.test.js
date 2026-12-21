'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { ToolRegistry } = require('../index.js');

test('register, list, and call', async () => {
  const tools = new ToolRegistry();
  tools.register('add', {
    description: 'Add two numbers',
    parameters: {
      type: 'object',
      properties: { a: { type: 'number' }, b: { type: 'number' } },
      required: ['a', 'b'],
    },
    handler: ({ a, b }) => a + b,
  });
  assert.strictEqual(tools.size, 1);
  assert.deepStrictEqual(tools.definitions()[0].name, 'add');
  assert.strictEqual(await tools.call('add', { a: 2, b: 3 }), 5);
});
test('async handlers and context pass through', async () => {
  const tools = new ToolRegistry();
  tools.register('who', { handler: async (_args, ctx) => ctx.user });
  assert.strictEqual(await tools.invoke('who', {}, { user: 'chris' }), 'chris');
});
test('clear errors', async () => {
  const tools = new ToolRegistry();
  tools.register('add', {
    parameters: { type: 'object', properties: {}, required: ['a'] },
    handler: () => 0,
  });
  assert.throws(() => tools.register('add', { handler: () => 0 }), /already registered/);
  await assert.rejects(() => tools.call('nope'), /unknown tool/);
  await assert.rejects(() => tools.call('add', {}), /missing required input: a/);
  assert.strictEqual(tools.unregister('add'), true);
  assert.strictEqual(tools.has('add'), false);
});

const { toolsFromOpenAPI, registerOpenAPI, mcpServerManifest } = require('../index.js');

const SPEC = {
  openapi: '3.1.0',
  servers: [{ url: 'https://api.example.com' }],
  paths: {
    '/wall/bricks': { get: { operationId: 'wallBricks', summary: 'List bricks' },
      post: { operationId: 'joinWall', summary: 'Join (write)' } },
    '/bible/{ref}': { get: { operationId: 'getPassage', summary: 'Passage',
      parameters: [{ name: 'ref', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'version', in: 'query', schema: { type: 'string' } }] } },
    '/old': { get: { operationId: 'oldThing', deprecated: true } },
  },
};

test('OpenAPI import is read-only by default and calls GET with params', async () => {
  const calls = [];
  const tools = toolsFromOpenAPI(SPEC, { fetchImpl: async (url, init) => {
    calls.push([url, init.method]);
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  } });
  assert.deepStrictEqual(tools.map((t) => t.name), ['wall_bricks', 'get_passage']);
  assert.strictEqual(tools[0].annotations.readOnlyHint, true);
  const registry = new ToolRegistry();
  assert.deepStrictEqual(registerOpenAPI(registry, SPEC, {
    fetchImpl: async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ url }) }),
  }), ['wall_bricks', 'get_passage']);
  const out = await registry.call('get_passage', { ref: 'John 3:16', version: 'KJV' });
  assert.strictEqual(out.url, 'https://api.example.com/bible/John%203%3A16?version=KJV');
  await assert.rejects(() => registry.call('get_passage', {}), /missing required input: ref/);
});

test('OpenAPI writes only when readOnly:false, annotated destructive', () => {
  const tools = toolsFromOpenAPI(SPEC, { readOnly: false });
  const write = tools.find((t) => t.name === 'join_wall');
  assert.strictEqual(write.annotations.destructiveHint, true);
});

test('MCP / OpenAI / Anthropic definition formats + manifest', () => {
  const registry = new ToolRegistry();
  registry.register('ping', { description: 'Ping', title: 'Ping',
    annotations: { readOnlyHint: true }, handler: () => 'pong' });
  assert.strictEqual(registry.toMCPTools()[0].inputSchema.type, 'object');
  assert.strictEqual(registry.toMCPTools()[0].annotations.readOnlyHint, true);
  assert.strictEqual(registry.toOpenAITools()[0].function.name, 'ping');
  assert.strictEqual(registry.toAnthropicTools()[0].input_schema.type, 'object');
  const m = mcpServerManifest({ name: 'io.github.Bowc92/adapt2us-mcp',
    description: 'x'.repeat(150), version: '0.2.0', packageName: 'adapt2us-mcp',
    repositoryUrl: 'https://github.com/Bowc92/adapt2us-mcp', websiteUrl: 'https://adapt2us.com' });
  assert.strictEqual(m.description.length, 100);
  assert.strictEqual(m.packages[0].transport.type, 'stdio');
});
