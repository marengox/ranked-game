// Judge context settings: how much context a judge gets per event, and how long MCP servers may take.
import { registerSettings } from '../core/settings.js';

const intBetween = (min, max) => (v) => (Number.isInteger(v) && v >= min && v <= max ? null : `must be a whole number from ${min} to ${max}`);

export const CONTEXT_SETTINGS = {
  'context.budgetChars': { default: 6000, validate: intBetween(500, 40_000), label: 'Most characters of context per event' },
  'context.mcpTimeoutMs': { default: 8000, validate: intBetween(1000, 30_000), label: 'Time limit per MCP call (ms)' },
};

registerSettings(CONTEXT_SETTINGS);
