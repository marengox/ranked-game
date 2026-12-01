// Deploy-time configuration: the only settings that come from the environment. Everything else lives in Postgres and
// is edited in the admin dashboard.
import { isIPv4 } from 'node:net';

export class ConfigError extends Error {
  constructor(problems) {
    super(`Configuration problems:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.problems = problems;
  }
}

const isLoopback = (host) => ['localhost', '::1', '[::1]'].includes(host) || (isIPv4(host) && host.startsWith('127.'));

export function loadConfig(env = process.env) {
  const problems = [];
  let url = null;
  try {
    url = new URL(env.APP_URL || 'http://localhost:3000');
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocol');
  } catch {
    problems.push('APP_URL must be a full http(s) URL, like https://ranked.example.com');
  }
  const secret = env.APP_SECRET || '';
  if (secret.length < 32) problems.push('APP_SECRET must be at least 32 characters (generate one with: openssl rand -hex 32)');
  const databaseUrl = env.DATABASE_URL || '';
  if (!/^(postgres(ql)?:\/\/|pglite:\/\/)/.test(databaseUrl)) {
    problems.push('DATABASE_URL must be postgres://... (or pglite://<dir> / pglite://memory for a trial without Postgres)');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) problems.push('PORT must be a port number');
  if (problems.length) throw new ConfigError(problems);

  const devLogin = env.RANKED_DEV_LOGIN === '1';
  const loopback = isLoopback(url.hostname);
  let host = env.HOST || (devLogin ? '127.0.0.1' : '0.0.0.0');
  if (devLogin && !loopback) {
    throw new ConfigError(['RANKED_DEV_LOGIN=1 is only allowed when APP_URL is a loopback address (localhost)']);
  }
  if (devLogin) {
    if (!isLoopback(host)) throw new ConfigError(['RANKED_DEV_LOGIN=1 requires a loopback HOST, such as 127.0.0.1 or ::1']);
    if (host === 'localhost') host = '127.0.0.1';
    if (host === '[::1]') host = '::1';
  }
  return Object.freeze({
    appUrl: url.origin,
    secure: url.protocol === 'https:',
    loopback,
    secret,
    databaseUrl,
    port,
    host,
    devLogin,
  });
}
