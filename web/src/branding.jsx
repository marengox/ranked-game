// Branding, loaded once from GET /api/branding (public): product name, accent colour, logo and favicon.
// Applies the accent to the CSS variables, the product name to the page title, and the favicon to the <link rel=icon>.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

export const DEFAULT_BRANDING = Object.freeze({
  productName: 'Ranked', companyName: '', accentColor: '#4f46e5', logoUrl: null, faviconUrl: '/branding/favicon',
});

const BrandingContext = createContext({ branding: DEFAULT_BRANDING, refresh: async () => {} });
export const useBranding = () => useContext(BrandingContext);

// Inline style for an element (or the page) that should use this accent instead of the season's (the game's palette,
// see theme.js). --accent-soft is a tint of the accent over the panel colour, so it follows light and dark mode; text
// on a custom accent is white (the Branding page checks that contrast).
export const accentVars = (color) => ({ '--accent': color, '--accent-soft': `color-mix(in srgb, ${color} 16%, var(--surface))`, '--on-accent': '#fff' });

function apply(branding) {
  const root = document.documentElement.style;
  if (branding.accentColor.toLowerCase() === DEFAULT_BRANDING.accentColor) {
    // The default accent means "the season's": the game's palette (theme.js) has tuned light and dark values.
    for (const k of Object.keys(accentVars(branding.accentColor))) root.removeProperty(k);
  } else {
    for (const [k, v] of Object.entries(accentVars(branding.accentColor))) root.setProperty(k, v);
  }
  document.title = branding.productName;
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.append(link);
  }
  link.removeAttribute('type');
  link.href = branding.faviconUrl;
}

export function BrandingProvider({ children }) {
  const [branding, setBranding] = useState(DEFAULT_BRANDING);
  const refresh = useCallback(async () => {
    try {
      setBranding({ ...DEFAULT_BRANDING, ...(await api('/api/branding')) });
    } catch {
      /* keep the defaults */
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { apply(branding); }, [branding]);
  return <BrandingContext.Provider value={{ branding, refresh }}>{children}</BrandingContext.Provider>;
}

// The brand mark: the uploaded logo, or the product name's first letter on the accent colour.
export function BrandMark({ small = false, logoUrl, productName }) {
  const { branding } = useBranding();
  const logo = logoUrl === undefined ? branding.logoUrl : logoUrl;
  const name = productName ?? branding.productName;
  const cls = `brand-mark${small ? ' sm' : ''}`;
  if (logo) return <img className={`${cls} brand-logo`} src={logo} alt={name} />;
  return <span className={cls} aria-hidden>{(name.trim()[0] || 'R').toUpperCase()}</span>;
}

// WCAG contrast ratio between two #rrggbb colours.
export function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
