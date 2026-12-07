// Anthropic through the Messages API (POST /messages). Structured output is a single tool whose input_schema is the
// schema. Plain fetch, no SDK.
// Effort: minimal and low force the tool directly. Medium and high turn on extended thinking with a token budget;
// thinking cannot be combined with a forced tool, so the tool is offered (tool_choice auto) and the prompt asks for
// it. If the model answers without calling it, one forced call without thinking follows.
import { aiError } from '../errors.js';
import { postJson } from './http.js';

export const id = 'anthropic';
export const label = 'Anthropic';
export const API_VERSION = '2023-06-01';
export const THINKING_BUDGET = { medium: 4000, high: 16000 };
const ANSWER_TOKENS = 4096;

// Older Claude models have no extended thinking.
const canThink = (model) => !/^claude-(instant|2|3-(?!7))/i.test(model);
export const toolName = (schemaName) => String(schemaName || 'answer').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'answer';

export function classify(status, data, retryAfterMs) {
  const type = String(data?.error?.type ?? '');
  const message = String(data?.error?.message ?? '');
  if (status === 401 || status === 403) return { error: aiError.auth(label, status) };
  if (status === 429) return { error: aiError.rateLimit(label, status, retryAfterMs), retry: true };
  if (status === 529 || status >= 500) return { error: aiError.unavailable(label, status === 529 ? 'overloaded (HTTP 529)' : `service error (HTTP ${status})`, status), retry: true };
  // The message is read to recognise billing problems, never echoed.
  if (/credit balance|billing/i.test(message)) return { error: aiError.quota(label, status) };
  return { error: aiError.badRequest(label, status, type.slice(0, 80)) };
}

export function buildRequest({ model, prompt, schema, schemaName, effort, think = true }) {
  const name = toolName(schemaName);
  const budget = think && canThink(model) ? THINKING_BUDGET[effort] : null;
  const tool = { name, description: 'Record your answer. Call this exactly once with the complete answer.', input_schema: schema };
  if (!budget) {
    return { model, max_tokens: ANSWER_TOKENS, messages: [{ role: 'user', content: prompt }], tools: [tool], tool_choice: { type: 'tool', name } };
  }
  return {
    model,
    max_tokens: budget + ANSWER_TOKENS,
    thinking: { type: 'enabled', budget_tokens: budget },
    messages: [{ role: 'user', content: `${prompt}\n\nGive your answer by calling the ${name} tool.` }],
    tools: [tool],
    tool_choice: { type: 'auto' },
  };
}

// Returns { output, usage } or { output: undefined, usage } when the model did not call the tool.
export function parseResponse(data, schemaName) {
  const usage = { inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 };
  if (data.stop_reason === 'refusal') throw Object.assign(aiError.refused(label), { usage });
  const call = (data.content ?? []).find((b) => b?.type === 'tool_use' && b.name === toolName(schemaName));
  if (call) {
    if (!call.input || typeof call.input !== 'object') throw Object.assign(aiError.invalidOutput(label, 'tool input is not an object'), { usage });
    return { output: call.input, usage };
  }
  if (data.stop_reason === 'max_tokens') throw Object.assign(aiError.invalidOutput(label, 'ran out of tokens before answering'), { usage });
  return { output: undefined, usage };
}

// A tool loop: the answer tool plus the lookup tools; the model calls lookups (at most maxToolCalls) until it calls
// the answer tool. Without thinking it must call some tool every turn (tool_choice any).
async function completeWithTools({ post, request, tools, onToolCall, maxToolCalls }) {
  const base = buildRequest({ ...request, think: true });
  const name = toolName(request.schemaName);
  const thinking = Boolean(base.thinking);
  const body = {
    ...base,
    tools: [...base.tools, ...tools.map((t) => ({ name: t.name, description: t.description ?? '', input_schema: t.parameters ?? { type: 'object', properties: {} } }))],
    tool_choice: thinking ? { type: 'auto' } : { type: 'any' },
  };
  const messages = [...base.messages];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let used = 0;
  for (let round = 0; round <= maxToolCalls + 1; round++) {
    const data = await post({ ...body, messages });
    usage.inputTokens += data.usage?.input_tokens ?? 0; usage.outputTokens += data.usage?.output_tokens ?? 0;
    const answer = parseResponse(data, request.schemaName);
    if (answer.output !== undefined) return { output: answer.output, usage };
    const uses = (data.content ?? []).filter((b) => b?.type === 'tool_use' && b.name !== name);
    if (!uses.length) break;
    messages.push({ role: 'assistant', content: data.content });
    const results = [];
    for (const use of uses) {
      const text = used < maxToolCalls ? await onToolCall(use.name, use.input ?? {}) : `No more lookups: answer now by calling ${name}.`;
      used += 1;
      results.push({ type: 'tool_result', tool_use_id: use.id, content: String(text ?? '') });
    }
    messages.push({ role: 'user', content: results });
  }
  throw Object.assign(aiError.invalidOutput(label, 'the model did not call the answer tool'), { usage });
}

export async function complete({ apiKey, baseUrl = 'https://api.anthropic.com/v1', fetch, sleep, retries, timeoutMs, tools = null, onToolCall = null, maxToolCalls = 3, ...request }) {
  const post = (body) => postJson({
    provider: label,
    url: `${baseUrl.replace(/\/+$/, '')}/messages`,
    headers: { 'x-api-key': apiKey, 'anthropic-version': API_VERSION },
    body,
    fetch, sleep, retries, timeoutMs, classify,
  });
  if (tools?.length && onToolCall) return completeWithTools({ post, request, tools, onToolCall, maxToolCalls });
  const call = (think) => post(buildRequest({ ...request, think }));
  const first = parseResponse(await call(true), request.schemaName);
  if (first.output !== undefined) return first;
  const second = parseResponse(await call(false), request.schemaName);
  const usage = { inputTokens: first.usage.inputTokens + second.usage.inputTokens, outputTokens: first.usage.outputTokens + second.usage.outputTokens };
  if (second.output === undefined) throw Object.assign(aiError.invalidOutput(label, 'the model did not call the answer tool'), { usage });
  return { output: second.output, usage };
}
