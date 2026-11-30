// Which sign-in providers are usable: enabled in settings and fully configured (client ID and secret).
import { readSettings } from '../core/settings.js';
import { revealSecret } from '../core/secrets.js';
import { PROVIDERS } from './oauth.js';

export async function providerCredentials(db, keys, provider) {
  if (!PROVIDERS[provider]) return null;
  const settings = await readSettings(db);
  const clientId = settings[`auth.${provider}.clientId`];
  const clientSecret = await revealSecret(db, keys, `auth.${provider}.clientSecret`);
  return clientId && clientSecret ? { clientId, clientSecret, enabled: settings['auth.providers'].includes(provider) } : null;
}

export async function signInOptions(db, keys) {
  const out = [];
  for (const id of Object.keys(PROVIDERS)) {
    const creds = await providerCredentials(db, keys, id);
    if (creds?.enabled) out.push({ id, label: PROVIDERS[id].label });
  }
  return out;
}
