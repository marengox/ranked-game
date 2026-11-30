// One JSON line per event on stdout.
export const createLog = (stream = process.stdout) => (event, details = {}) =>
  stream.write(`${JSON.stringify({ timestamp: new Date().toISOString(), event, ...details })}\n`);
export const silentLog = () => {};
