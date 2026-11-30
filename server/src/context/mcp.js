// A minimal MCP client over Streamable HTTP (JSON-RPC 2.0 POSTs; answers as JSON or a text/event-stream), with fetch
// and no SDK. Ranked only lists tools and calls the ones an admin allowed: it never sends anything else.
//
// createMcpClient({ url, token, fetch, timeoutMs, lookup, allowPrivate }) -> { initialize(), listTools(), callTool(name, args) }
import { checkUrl, readCapped } from './ssrf.js';
import { ContextError } from './errors.js';
import { clip } from './text.js';

export const PROTOCOL_VERSION = '2025-06-18';
const CLIENT = { name: 'ranked-judge-context', version: '1' };
const MAX_BYTES = 1_000_000;

// Finds the JSON-RPC answer to `id` in an SSE body (events separated by blank lines, data: lines joined).
export function parseSse(text, id) {
  for (const block of String(text).split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (!data) continue;
    let msg;
    try { msg = JSON.parse(data); } catch { continue; }
    for (const m of Array.isArray(msg) ? msg : [msg]) if (m && m.id === id && ('result' in m || 'error' in m)) return m;
  }
  return null;
}

// The text of a tools/call result: text content joined, structured content as JSON, other content types named.
export function resultText(result) {
  const parts = [];
  for (const item of Array.isArray(result?.content) ? result.content : []) {
    if (item?.type === 'text' && typeof item.text === 'string') parts.push(item.text);
    else if (item?.type === 'resource' && typeof item.resource?.text === 'string') parts.push(item.resource.text);
    else if (item?.type) parts.push(`[${item.type}]`);
  }
  if (!parts.length && result?.structuredContent !== undefined) parts.push(JSON.stringify(result.structuredContent));
  return parts.join('\n').trim();
}

export function createMcpClient({ url, token = null, fetch = globalThis.fetch, timeoutMs = 8000, lookup, allowPrivate = false, maxBytes = MAX_BYTES }) {
  let session = null; // { id, protocolVersion, serverInfo }
  let nextId = 1;

  async function post(message) {
    await checkUrl(url, { lookup, allowPrivate });
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(session?.id ? { 'Mcp-Session-Id': session.id } : {}),
      ...(session?.protocolVersion ? { 'MCP-Protocol-Version': session.protocolVersion } : {}),
    };
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(message), redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    const notification = message.id === undefined;
    if (res.status === 401 || res.status === 403) { await res.body?.cancel().catch(() => {}); throw new ContextError('auth', `The MCP server refused the token (HTTP ${res.status})`); }
    if (res.status === 404 && session?.id) { await res.body?.cancel().catch(() => {}); throw new ContextError('session_expired', 'The MCP session expired'); }
    if (res.status >= 300 && res.status < 400) { await res.body?.cancel().catch(() => {}); throw new ContextError('http', 'The MCP server redirected; use its final address'); }
    if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new ContextError('http', `The MCP server answered HTTP ${res.status}`); }
    if (notification) { await res.body?.cancel().catch(() => {}); return { res, msg: null }; }
    const { text, truncated } = await readCapped(res, maxBytes);
    const type = (res.headers.get('content-type') ?? '').toLowerCase();
    let msg = null;
    if (type.includes('text/event-stream')) msg = parseSse(text, message.id);
    else {
      try {
        const body = JSON.parse(text);
        msg = Array.isArray(body) ? body.find((m) => m?.id === message.id) : body;
      } catch { msg = null; }
    }
    if (!msg) throw new ContextError('protocol', truncated ? 'The MCP answer was too large' : 'The MCP server sent no JSON-RPC answer');
    if (msg.error) throw new ContextError('rpc', clip(`${msg.error.message ?? 'error'} (${msg.error.code ?? '?'})`, 200));
    return { res, msg };
  }

  async function initialize() {
    session = null;
    const { res, msg } = await post({ jsonrpc: '2.0', id: nextId++, method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT } });
    const result = msg.result ?? {};
    session = { id: res.headers.get('mcp-session-id') || null, protocolVersion: typeof result.protocolVersion === 'string' ? result.protocolVersion : PROTOCOL_VERSION, serverInfo: result.serverInfo ?? null };
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return { protocolVersion: session.protocolVersion, serverInfo: session.serverInfo, capabilities: result.capabilities ?? {} };
  }

  async function request(method, params) {
    if (!session) await initialize();
    try {
      return (await post({ jsonrpc: '2.0', id: nextId++, method, params })).msg.result;
    } catch (error) {
      if (error.code !== 'session_expired') throw error;
      await initialize();
      return (await post({ jsonrpc: '2.0', id: nextId++, method, params })).msg.result;
    }
  }

  return {
    initialize,
    get serverInfo() { return session?.serverInfo ?? null; },
    // [{ name, description, inputSchema, readOnly }] (at most 5 pages).
    async listTools() {
      const tools = [];
      let cursor;
      for (let page = 0; page < 5; page++) {
        const result = await request('tools/list', cursor ? { cursor } : {});
        for (const t of Array.isArray(result?.tools) ? result.tools : []) {
          if (!t || typeof t.name !== 'string') continue;
          tools.push({
            name: t.name.slice(0, 120),
            description: clip(t.description ?? '', 500),
            inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object' },
            readOnly: t.annotations?.readOnlyHint === true,
            destructive: t.annotations?.readOnlyHint !== true && t.annotations?.destructiveHint === true,
          });
        }
        cursor = result?.nextCursor;
        if (!cursor) break;
      }
      return tools;
    },
    // { text, isError }. A tool error is returned (isError), not thrown.
    async callTool(name, args = {}) {
      const result = await request('tools/call', { name, arguments: args });
      return { text: resultText(result), isError: result?.isError === true };
    },
  };
}
