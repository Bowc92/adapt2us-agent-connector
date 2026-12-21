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
