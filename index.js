'use strict';

// Minimal agent tool registry: register tools once, list them in a
// model-ready shape, and call them by name with basic input checking.
// Zero dependencies, no framework lock-in — drop it into any agent loop.

class ToolRegistry {
  constructor() {
    this._tools = new Map();
  }

  /**
   * @param {string} name unique tool name, e.g. "search_verses"
   * @param {{description?:string, parameters?:object,
   *          handler:Function, overwrite?:boolean}} tool
   *   parameters is a JSON-Schema object:
   *   { type:'object', properties:{...}, required:[...] }
   */
  register(name, tool = {}) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new TypeError('tool name must be a non-empty string');
    }
    const handler = tool.handler || tool.run || tool.execute;
    if (typeof handler !== 'function') {
      throw new TypeError(`tool "${name}" needs a handler function`);
    }
    if (this._tools.has(name) && !tool.overwrite) {
      throw new Error(`tool "${name}" is already registered (pass overwrite:true to replace it)`);
    }
    this._tools.set(name, {
      name,
      description: tool.description || '',
      parameters: tool.parameters || tool.inputSchema ||
        { type: 'object', properties: {} },
      handler,
      title: tool.title || undefined,
      annotations: tool.annotations || undefined,
    });
    return this;
  }

  has(name) { return this._tools.has(name); }
  get(name) { return this._tools.get(name) || null; }
  unregister(name) { return this._tools.delete(name); }
  get size() { return this._tools.size; }

  /** Model-ready tool definitions: [{ name, description, parameters }] */
  definitions() {
    return [...this._tools.values()].map((t) => {
      const out = { name: t.name, description: t.description, parameters: t.parameters };
      if (t.title) out.title = t.title;
      if (t.annotations) out.annotations = t.annotations;
      return out;
    });
  }

  /** MCP tools/list shape: [{ name, title?, description, inputSchema, annotations? }] */
  toMCPTools() {
    return this.definitions().map(({ name, title, description, parameters, annotations }) => {
      const out = { name, description, inputSchema: parameters };
      if (title) out.title = title;
      if (annotations) out.annotations = annotations;
      return out;
    });
  }

  /** OpenAI / ChatGPT function-calling shape. */
  toOpenAITools() {
    return this.definitions().map(({ name, description, parameters }) =>
      ({ type: 'function', function: { name, description, parameters } }));
  }

  /** Anthropic / Claude tool-use shape. */
  toAnthropicTools() {
    return this.definitions().map(({ name, description, parameters }) =>
      ({ name, description, input_schema: parameters }));
  }

  list() { return this.definitions(); }

  /**
   * Call a tool by name. Throws on unknown tool or missing required input;
   * the handler's own errors pass through unchanged.
   */
  async call(name, args = {}, context = {}) {
    const tool = this._tools.get(name);
    if (!tool) {
      const known = [...this._tools.keys()].join(', ') || '(none)';
      throw new Error(`unknown tool "${name}". Registered: ${known}`);
    }
    const input = args == null ? {} : args;
    if (typeof input !== 'object' || Array.isArray(input)) {
      throw new TypeError(`tool "${name}" expects an object of arguments`);
    }
    const required = (tool.parameters && tool.parameters.required) || [];
    const missing = required.filter(
      (key) => input[key] === undefined || input[key] === null || input[key] === '',
    );
    if (missing.length) {
      throw new TypeError(`tool "${name}" missing required input: ${missing.join(', ')}`);
    }
    return tool.handler(input, context);
  }

  // Alias matching common agent-loop naming.
  invoke(name, args, context) { return this.call(name, args, context); }
}


const READ_ONLY = Object.freeze({
  readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true,
});

function slugToolName(raw) {
  return String(raw || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'tool';
}

/**
 * Turn an OpenAPI 3.x document into registry-ready tools.
 * Safe by default: only GET operations, deprecated operations skipped.
 * Pass { readOnly:false } to include writes — each such tool is annotated
 * destructiveHint:true so MCP clients can ask before calling it.
 * Handlers use global fetch (or options.fetchImpl) and never send
 * credentials unless options.headers supplies them explicitly.
 */
function toolsFromOpenAPI(spec, options = {}) {
  if (!spec || typeof spec !== 'object' || !spec.paths) {
    throw new TypeError('toolsFromOpenAPI needs an OpenAPI document with paths');
  }
  const readOnly = options.readOnly !== false;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const base = String(options.baseUrl ||
    (spec.servers && spec.servers[0] && spec.servers[0].url) || '').replace(/\/$/, '');
  const include = options.include ? new Set(options.include) : null;
  const exclude = new Set(options.exclude || []);
  const tools = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    if (!item || typeof item !== 'object') continue;
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const op = item[method];
      if (!op || op.deprecated) continue;
      if (readOnly && method !== 'get') continue;
      const name = slugToolName(op.operationId || `${method}_${path}`);
      if ((include && !include.has(name)) || exclude.has(name)) continue;
      const params = [...(item.parameters || []), ...(op.parameters || [])]
        .filter((x) => x && x.name && (x.in === 'path' || x.in === 'query'));
      const properties = {};
      const required = [];
      for (const param of params) {
        properties[param.name] = param.schema || { type: 'string' };
        if (param.description) properties[param.name] = { ...properties[param.name], description: param.description };
        if (param.required || param.in === 'path') required.push(param.name);
      }
      const hasBody = method !== 'get' && op.requestBody;
      if (hasBody) {
        properties.body = { type: 'object', description: 'JSON request body' };
        if (op.requestBody.required) required.push('body');
      }
      tools.push({
        name,
        description: op.summary || op.description || `${method.toUpperCase()} ${path}`,
        parameters: { type: 'object', properties, ...(required.length ? { required } : {}) },
        annotations: method === 'get' ? { ...READ_ONLY }
          : { readOnlyHint: false, destructiveHint: true, idempotentHint: method === 'put' || method === 'delete', openWorldHint: true },
        handler: async (args = {}) => {
          let urlPath = path;
          const query = new URLSearchParams();
          for (const param of params) {
            const value = args[param.name];
            if (value === undefined || value === null) continue;
            if (param.in === 'path') urlPath = urlPath.replace(`{${param.name}}`, encodeURIComponent(String(value)));
            else query.set(param.name, String(value));
          }
          const url = base + urlPath + (query.toString() ? `?${query}` : '');
          const res = await fetchImpl(url, {
            method: method.toUpperCase(),
            headers: { accept: 'application/json', ...(options.headers || {}),
              ...(hasBody ? { 'content-type': 'application/json' } : {}) },
            ...(hasBody ? { body: JSON.stringify(args.body || {}) } : {}),
          });
          const text = await res.text();
          let data; try { data = JSON.parse(text); } catch { data = text; }
          if (!res.ok) throw new Error(`${method.toUpperCase()} ${urlPath} returned ${res.status}`);
          return data;
        },
      });
    }
  }
  return tools;
}

/** Register every tool from an OpenAPI document; returns the tool names. */
function registerOpenAPI(registry, spec, options = {}) {
  const tools = toolsFromOpenAPI(spec, options);
  for (const tool of tools) registry.register(tool.name, tool);
  return tools.map((t) => t.name);
}

/**
 * Build an official MCP registry server.json manifest for an npm stdio
 * server. Description is truncated to the registry's 100-char limit.
 */
function mcpServerManifest({ name, description, version, repositoryUrl, packageName, websiteUrl }) {
  if (!name || !version || !packageName) {
    throw new TypeError('mcpServerManifest needs name, version and packageName');
  }
  const manifest = {
    $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    name,
    description: String(description || '').slice(0, 100),
    version,
    packages: [{ registryType: 'npm', identifier: packageName, version, transport: { type: 'stdio' } }],
  };
  if (repositoryUrl) manifest.repository = { url: repositoryUrl, source: 'github' };
  if (websiteUrl) manifest.websiteUrl = websiteUrl;
  return manifest;
}

module.exports = { ToolRegistry, READ_ONLY, toolsFromOpenAPI, registerOpenAPI, mcpServerManifest, slugToolName };
