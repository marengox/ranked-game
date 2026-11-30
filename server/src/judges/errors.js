// Errors from AI providers. Every error has a stable code and a transient flag: transient errors (limits, outages,
// missing or rejected keys) say nothing about the event being judged, so callers wait and try again on a later pass.
// Messages never echo provider response bodies: those can quote private evidence.
export class AiError extends Error {
  constructor(code, message, { status = null, transient = false, provider = null, retryAfterMs = null } = {}) {
    super(message);
    this.name = 'AiError';
    Object.assign(this, { code, status, transient, provider, retryAfterMs });
  }
}

export const aiError = {
  auth: (provider, status) => new AiError('auth', `${provider}: the API key was rejected (HTTP ${status})`, { status, transient: true, provider }),
  rateLimit: (provider, status, retryAfterMs = null) => new AiError('rate_limit', `${provider}: rate limited (HTTP ${status})`, { status, transient: true, provider, retryAfterMs }),
  quota: (provider, status) => new AiError('quota', `${provider}: the account is out of credit or over its quota (HTTP ${status})`, { status, transient: true, provider }),
  unavailable: (provider, detail, status = null) => new AiError('unavailable', `${provider}: ${detail}`, { status, transient: true, provider }),
  badRequest: (provider, status, detail = '') => new AiError('bad_request', `${provider}: request refused (HTTP ${status})${detail ? `: ${detail}` : ''}`, { status, provider }),
  refused: (provider, detail = 'the model declined to answer') => new AiError('refused', `${provider}: ${detail}`, { provider }),
  invalidOutput: (provider, detail) => new AiError('invalid_output', `${provider}: invalid output (${detail})`, { provider }),
  notConfigured: (detail) => new AiError('not_configured', detail, { transient: true }),
};
