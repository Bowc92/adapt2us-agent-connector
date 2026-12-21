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
    });
    return this;
  }

  has(name) { return this._tools.has(name); }
  get(name) { return this._tools.get(name) || null; }
  unregister(name) { return this._tools.delete(name); }
  get size() { return this._tools.size; }

  /** Model-ready tool definitions: [{ name, description, parameters }] */
  definitions() {
    return [...this._tools.values()].map(({ name, description, parameters }) =>
      ({ name, description, parameters }));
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

module.exports = { ToolRegistry };
