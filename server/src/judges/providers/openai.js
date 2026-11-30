// OpenAI through the Responses API (POST /responses) with JSON-schema structured output. Plain fetch, no SDK.
// Reasoning models (gpt-5 family, o-series) get the effort as reasoning.effort; other models ignore it.
import { aiError } from '../errors.js';
import { postJson } from './http.js';

export const id = 'openai';
export const label = 'OpenAI';

const isReasoning = (model) => /^(o\d|gpt-5)/i.test(model) && !/chat/i.test(model);
const reasoningEffort = (model, effort) => {
  if (!effort || !isReasoning(model)) return null;
  // Only the gpt-5 family knows "minimal"; o-series models start at low.
  return effort === 'minimal' && !/^gpt-5/i.test(model) ? 'low' : effort;
};

// Strict mode needs every object closed (additionalProperties: false) with every property required.
export function isStrict(schema) {
  if (!schema || typeof schema !== 'object') return true;
  if (schema.type === 'object' || schema.properties) {
    const keys = Object.keys(schema.properties ?? {});
    if (schema.additionalProperties !== false) return false;
    if (keys.length !== (schema.required ?? []).length || !keys.every((k) => schema.required.includes(k))) return false;
    if (!Object.values(schema.properties ?? {}).every(isStrict)) return false;
  }
  if (schema.items && !isStrict(schema.items)) return false;
  return true;
}

export function classify(status, data, retryAfterMs) {
  const code = String(data?.error?.code ?? data?.error?.type ?? '');
  if (status === 401 || status === 403) return { error: aiError.auth(label, status) };
  if (status === 429 && /insufficient_quota|billing/.test(code)) return { error: aiError.quota(label, status) };
  if (status === 429) return { error: aiError.rateLimit(label, status, retryAfterMs), retry: true };
  if (status >= 500) return { error: aiError.unavailable(label, `service error (HTTP ${status})`, status), retry: true };
  // Only the error code and parameter name: provider messages can quote the prompt.
  const param = typeof data?.error?.param === 'string' ? data.error.param.slice(0, 80) : '';
  return { error: aiError.badRequest(label, status, [code.slice(0, 80), param && `param ${param}`].filter(Boolean).join(', ')) };
}

export function buildRequest({ model, prompt, schema, schemaName, effort, maxOutputTokens = null }) {
  const effortValue = reasoningEffort(model, effort);
  return {
    model,
    input: prompt,
    store: false,
    text: { format: { type: 'json_schema', name: schemaName, schema, strict: isStrict(schema) } },
    ...(effortValue ? { reasoning: { effort: effortValue } } : {}),
    ...(maxOutputTokens ? { max_output_tokens: maxOutputTokens } : {}),
  };
}

export function parseResponse(data) {
  const usage = { inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 };
  const parts = (data.output ?? []).filter((item) => item?.type === 'message').flatMap((item) => item.content ?? []);
  if (parts.some((p) => p?.type === 'refusal')) throw Object.assign(aiError.refused(label), { usage });
  if (data.status === 'incomplete') {
    const reason = data.incomplete_details?.reason ?? 'unknown';
    throw Object.assign(reason === 'content_filter' ? aiError.refused(label, 'the answer was filtered') : aiError.invalidOutput(label, `incomplete: ${reason}`), { usage });
  }
  if (data.status === 'failed') throw Object.assign(aiError.unavailable(label, 'the response failed'), { usage });
  const text = parts.filter((p) => p?.type === 'output_text').map((p) => p.text).join('');
  if (!text) throw Object.assign(aiError.invalidOutput(label, 'no text in the answer'), { usage });
  try {
    return { output: JSON.parse(text), usage };
  } catch {
    throw Object.assign(aiError.invalidOutput(label, 'the answer is not JSON'), { usage });
  }
}

export async function complete({ apiKey, baseUrl = 'https://api.openai.com/v1', fetch, sleep, retries, timeoutMs, ...request }) {
  const data = await postJson({
    provider: label,
    url: `${baseUrl.replace(/\/+$/, '')}/responses`,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: buildRequest(request),
    fetch, sleep, retries, timeoutMs, classify,
  });
  return parseResponse(data);
}
