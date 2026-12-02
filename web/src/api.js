export class ApiError extends Error {
  constructor(status, error) {
    super(error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = error?.code;
    this.fields = error?.fields || {};
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error);
  return data;
}

export const SIGN_IN_ERRORS = {
  not_invited: 'Your account has not been invited. Ask an admin to invite you or allow your email domain.',
  disabled: 'Your account has been disabled. Ask an admin.',
  no_verified_email: 'That account has no verified email address.',
  state_mismatch: 'The sign-in took too long or was opened in another tab. Try again.',
  cancelled: 'Sign-in was cancelled.',
  provider_unavailable: 'That sign-in method is not available.',
  provider_error: 'The sign-in provider returned an error. Check the client ID, secret and callback URL.',
  client_rejected: 'The sign-in provider rejected the client ID and secret. Paste the client secret again (or create a new one) and make sure it belongs to this client ID.',
  setup_link_invalid: 'This setup link is invalid, used or expired. Run "npm run setup-link" on the server for a new one.',
};
