# adapt2us-agent-connector

A minimal, zero-dependency agent tool registry for Node 18+. Register
tools once, list them in a model-ready shape, call them by name — drop it
into any agent loop without adopting a framework. Import tools from an
OpenAPI document (read-only by default) and export definitions for MCP,
OpenAI/ChatGPT, or Anthropic/Claude.

```js
const { ToolRegistry } = require('adapt2us-agent-connector');

const tools = new ToolRegistry();

tools.register('search_verses', {
  description: 'Search Bible verses by keyword',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
  },
  handler: async ({ query }, context) => {
    // context is whatever your loop passes through (user, session, ...)
    return [`results for ${query}`];
  },
});

tools.definitions();
// [{ name: 'search_verses', description: '...', parameters: {...} }]
// — hand this list to your model as its available tools.

await tools.call('search_verses', { query: 'love' }, { user: 'chris' });
```

## OpenAPI import (safe by default)

```js
const { ToolRegistry, registerOpenAPI, mcpServerManifest } =
  require('adapt2us-agent-connector');

const tools = new ToolRegistry();
registerOpenAPI(tools, openapiDocument); // GET operations only;
  // deprecated skipped; writes need { readOnly: false } and are
  // annotated destructiveHint:true so clients can ask first.

tools.toMCPTools();       // MCP tools/list shape (+ annotations)
tools.toOpenAITools();    // OpenAI / ChatGPT function calling
tools.toAnthropicTools(); // Anthropic / Claude tool use

mcpServerManifest({ name: 'io.github.You/your-mcp', version: '0.2.0',
  packageName: 'your-mcp', description: '...',
  repositoryUrl: 'https://github.com/You/your-mcp' }); // server.json
```

Handlers never send credentials unless you pass `headers` explicitly.

## Behavior

- Duplicate registration throws unless you pass `overwrite: true`
- Calling an unknown tool throws and lists what *is* registered
- Missing required input throws before your handler runs
- Sync and async handlers both work; handler errors pass through unchanged
- `has` / `get` / `unregister` / `size` for managing the registry

## Install

```sh
npm install adapt2us-agent-connector
```

## Test

```sh
npm test
```

## License

MIT — see [LICENSE](LICENSE). Contributions welcome, see
[CONTRIBUTING.md](CONTRIBUTING.md).

Built by [ADAPT2US](https://adapt2us.com).
