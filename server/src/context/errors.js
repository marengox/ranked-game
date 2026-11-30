// Errors from context sources. code is stable and shown to admins; messages never contain credentials or bodies.
export class ContextError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// A short, safe description of any error for last_error and test results.
export const describeError = (error) => {
  if (error instanceof ContextError) return `${error.code}: ${error.message}`;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout: no answer in time';
  return `error: ${String(error?.message ?? error).slice(0, 200)}`;
};
