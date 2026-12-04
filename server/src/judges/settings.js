// AI settings and secrets: per role (gate, score, judge) the provider, model, reasoning effort and concurrency, plus
// the gate's threshold. Models are free text so admins can pick any current model; the defaults are public models.
import { registerSettings } from '../core/settings.js';
import { registerSecrets } from '../core/secrets.js';

export const ROLES = ['gate', 'score', 'judge'];
export const PROVIDER_IDS = ['openai', 'anthropic'];
export const EFFORTS = ['minimal', 'low', 'medium', 'high'];

export const PROVIDER_INFO = {
  openai: { label: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', models: { gate: 'gpt-5-mini', score: 'gpt-5', judge: 'gpt-5' } },
  anthropic: { label: 'Anthropic', keyUrl: 'https://console.anthropic.com/settings/keys', models: { gate: 'claude-haiku-4-5', score: 'claude-sonnet-4-5', judge: 'claude-sonnet-4-5' } },
};

export const ROLE_INFO = {
  gate: { label: 'Relevance gate', description: 'Fast first pass: is this event real, relevant work at all? For outreach stages it is the whole judge (with signed-document sorting), and the points table prices them.', effort: 'low', concurrency: 4 },
  score: { label: 'Impact scorer', description: 'Picks the impact tier for pull requests, commits and social posts that pass the gate.', effort: 'medium', concurrency: 2 },
  judge: { label: 'Judge', description: 'Sizes pull requests and commits, checks sales claims and goals.', effort: 'medium', concurrency: 2 },
};

const oneOf = (values) => (v) => (values.includes(v) ? null : `must be one of ${values.join(', ')}`);
const model = (v) => (typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/.test(v) ? null : 'must be a model name (letters, digits, . _ - : / @)');
const intRange = (min, max) => (v) => (Number.isInteger(v) && v >= min && v <= max ? null : `must be a whole number from ${min} to ${max}`);
const fraction = (v) => (typeof v === 'number' && v >= 0 && v <= 1 ? null : 'must be a number from 0 to 1');
const baseUrl = (v) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.search && !u.hash ? null : 'must be an http(s) URL';
  } catch {
    return 'must be an http(s) URL';
  }
};

export const AI_SETTINGS = {
  'ai.openai.baseUrl': { default: 'https://api.openai.com/v1', validate: baseUrl, label: 'OpenAI API base URL' },
  'ai.anthropic.baseUrl': { default: 'https://api.anthropic.com/v1', validate: baseUrl, label: 'Anthropic API base URL' },
  'ai.gate.threshold': { default: 0.5, validate: fraction, label: 'Gate: minimum confidence to pass an event to the scorer' },
};
for (const role of ROLES) {
  const info = ROLE_INFO[role];
  AI_SETTINGS[`ai.${role}.provider`] = { default: 'openai', validate: oneOf(PROVIDER_IDS), label: `${info.label}: provider` };
  AI_SETTINGS[`ai.${role}.model`] = { default: PROVIDER_INFO.openai.models[role], validate: model, label: `${info.label}: model` };
  AI_SETTINGS[`ai.${role}.effort`] = { default: info.effort, validate: oneOf(EFFORTS), label: `${info.label}: reasoning effort` };
  AI_SETTINGS[`ai.${role}.concurrency`] = { default: info.concurrency, validate: intRange(1, 64), label: `${info.label}: calls at once` };
}

export const AI_SECRETS = {
  'ai.openai.apiKey': { label: 'OpenAI API key' },
  'ai.anthropic.apiKey': { label: 'Anthropic API key' },
};

registerSettings(AI_SETTINGS);
registerSecrets(AI_SECRETS);

export const apiKeySecret = (provider) => `ai.${provider}.apiKey`;

// The role's configuration out of a full settings object.
export const roleConfig = (values, role) => ({
  provider: values[`ai.${role}.provider`],
  model: values[`ai.${role}.model`],
  effort: values[`ai.${role}.effort`],
  concurrency: values[`ai.${role}.concurrency`],
  ...(role === 'gate' ? { threshold: values['ai.gate.threshold'] } : {}),
});
