# adapt2us-agent-connector

A minimal, zero-dependency agent tool registry for Node 18+. Register
tools once, list them in a model-ready shape, call them by name — drop it
into any agent loop without adopting a framework.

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
