// The OAuth grant is a Google account, not the player's Ranked sign-in. Only a primary grant
// can supply Calendar, Meet and Drive. Bind a reconnect to the row chosen before leaving Ranked.
import { ConnectError } from '../oauth.js';
import { GMAIL_SCOPE } from './client.js';

export const canAddMailbox = (settings) => settings.auth !== 'serviceAccount' && Boolean(settings.gmail);

export function googleConsent(settings, accounts, params) {
  const add = params.get('add') === '1';
  const selected = params.get('connection');
  const primary = accounts.find((a) => a.primary);
  if (add) {
    if (selected !== null || !primary || !canAddMailbox(settings)) return null;
    return { primary: false, id: null };
  }
  const target = selected === null ? primary : accounts.find((a) => String(a.id) === selected);
  if (selected !== null && (!target || (!target.primary && !canAddMailbox(settings)))) return null;
  return { primary: target?.primary ?? true, id: target?.id ?? null };
}

export function googleAuthorization(grant, user, scopes) {
  return {
    scopes: grant.primary ? scopes : ['openid', 'email', 'profile', GMAIL_SCOPE],
    user: { ...user, extraParams: { ...user.extraParams, prompt: 'select_account consent',
      ...(!grant.primary ? { include_granted_scopes: 'false' } : {}) } },
  };
}

// The signed grant captures whether the member asked to add or reconnect. Recheck inside
// the save transaction: a disconnected account must not return on a late callback.
export function googleTarget(accounts, externalId, grant) {
  const existing = accounts.find((r) => r.external_id === externalId);
  if (grant?.id != null) {
    const selected = accounts.find((r) => r.id === grant.id);
    if (!selected || selected.is_primary !== grant.primary) throw new ConnectError('connection_changed', 'Connection changed');
    if (existing !== selected) throw new ConnectError('wrong_account', 'Select the original Google account');
  } else if (grant && existing) {
    throw new ConnectError('account_exists', 'Google account already connected');
  }
  const hasPrimary = accounts.some((r) => r.is_primary);
  if (grant && grant.id == null && grant.primary === hasPrimary) throw new ConnectError('connection_changed', 'Primary account changed');
  return { existing, primary: existing?.is_primary ?? !hasPrimary };
}
