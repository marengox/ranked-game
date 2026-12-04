// Hosted connections: the provider runs the sign-in on its own page and keeps the account's session; Ranked keeps
// only the provider's account id. The connector makes the link (user.link), the provider calls our signed notify URL
// once the account is linked (user.complete turns that call into a profile), and disconnect asks the provider to
// let the account go (user.disconnect).
import { saveConnection, readConnection } from './connections.js';
import { recordError } from './status.js';

// How long a hosted login link, and the signed notify URL inside it, stay valid.
export const HOSTED_LINK_TTL_MS = 60 * 60 * 1000;
// The notify call can arrive a little after the link expires (the player finished just in time).
const NOTIFY_GRACE_MS = 15 * 60 * 1000;

export async function hostedReady(connector, ctx) {
  return typeof connector.user.ready === 'function' ? Boolean(await connector.user.ready(ctx)) : true;
}

// The provider's login URL for this user. A user whose connection exists (usually in error) reconnects it.
export async function hostedLink(connector, ctx, { userId, now = new Date() }) {
  const connection = await readConnection(ctx.db, ctx.keys, connector.id, userId);
  const state = ctx.keys.sign({ id: connector.id, user: userId, hosted: true }, HOSTED_LINK_TTL_MS + NOTIFY_GRACE_MS);
  const back = `${ctx.appUrl}/me/connections`;
  const { url } = await connector.user.link(ctx, {
    userId, connection,
    expiresAt: new Date(+now + HOSTED_LINK_TTL_MS),
    notifyUrl: `${ctx.appUrl}/connect/${connector.id}/notify?state=${encodeURIComponent(state)}`,
    successUrl: `${back}?connected=${encodeURIComponent(connector.id)}`,
    failureUrl: `${back}?error=hosted_failed&connector=${encodeURIComponent(connector.id)}`,
  });
  if (!url) throw new Error(`${connector.label} returned no login link`);
  return url;
}

// The user a notify state was signed for, or null when it is forged, expired or for another connector.
export function hostedUser(connector, keys, state) {
  const saved = keys.verify(state);
  return saved?.hosted === true && saved.id === connector.id && Number.isInteger(saved.user) ? saved.user : null;
}

// Stores the account the provider reported for userId. Returns false when the call was not a completed link.
// A new account replacing an older one releases the older one at the provider.
export async function completeHosted(connector, ctx, { userId, payload }) {
  const profile = await connector.user.complete(ctx, payload);
  if (!profile?.externalId) return false;
  const previous = await readConnection(ctx.db, ctx.keys, connector.id, userId);
  await saveConnection(ctx.db, ctx.keys, { connector: connector.id, userId, profile }, { id: userId });
  if (previous?.externalId && previous.externalId !== String(profile.externalId)) await releaseHosted(connector, ctx, previous);
  return true;
}

// Asks the provider to drop the account. Never blocks a disconnect: a failure goes to the admin's recent errors so
// someone can remove the account at the provider by hand.
export async function releaseHosted(connector, ctx, connection) {
  if (typeof connector.user?.disconnect !== 'function' || !connection) return;
  try {
    await connector.user.disconnect(ctx, connection);
  } catch (error) {
    ctx.log('release_failed', { user: connection.userId, error: error.message });
    await recordError(ctx.db, connector.id, 'disconnect', `Could not remove ${connection.label ?? connection.externalId} from ${connector.user.provider ?? connector.label}: ${error.message}`).catch(() => {});
  }
}
