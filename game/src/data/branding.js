// The company's branding, from the server's public GET /api/branding: { productName, companyName, accentColor, homeUrl, logoUrl,
// faviconUrl }. It is the dashboard's API at the site root (the game lives under /play/), so the URL is absolute. Missing,
// slow or malformed answers fall back to DEFAULT_BRANDING field by field: the game never waits on it or fails because of it.

export const BRANDING_URL = '/api/branding';
export const DEFAULT_BRANDING = Object.freeze({ productName: 'Ranked', companyName: null, accentColor: null, homeUrl: null, logoUrl: null, faviconUrl: null });

const text = (v, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
// Only same-site paths or http(s) URLs, so a stored value can never become a javascript: link.
const url = (v) => (typeof v === 'string' && (/^\/(?!\/)/.test(v) || /^https?:\/\//i.test(v)) ? v : null);

export function normalizeBranding(input) {
  const b = input && typeof input === 'object' ? input : {};
  return {
    productName: text(b.productName) ?? DEFAULT_BRANDING.productName,
    companyName: text(b.companyName),
    accentColor: typeof b.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(b.accentColor) ? b.accentColor.toLowerCase() : null,
    homeUrl: url(b.homeUrl),
    logoUrl: url(b.logoUrl),
    faviconUrl: url(b.faviconUrl),
  };
}

export async function loadBranding({ fetchFn = (...a) => fetch(...a), timeoutMs = 3000, offline = false } = {}) {
  if (offline) return { ...DEFAULT_BRANDING };
  try {
    const response = await fetchFn(BRANDING_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response?.ok) return { ...DEFAULT_BRANDING };
    return normalizeBranding(await response.json());
  } catch {
    return { ...DEFAULT_BRANDING };
  }
}

// The page title and the favicon (the game's own icon stays when the server has none).
export function applyBranding(branding, doc = globalThis.document) {
  if (!doc) return;
  doc.title = branding.productName;
  doc.querySelector('meta[name="description"]')?.setAttribute('content', `${branding.productName}: the team's leaderboard, as a game.`);
  if (branding.faviconUrl) for (const link of doc.querySelectorAll('link[rel~="icon"]')) { link.href = branding.faviconUrl; link.removeAttribute('type'); }
}
